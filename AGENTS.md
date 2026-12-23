# DevDigest

Local-first AI PR review. Five standalone packages — NOT a workspace: each has
its own package.json + lockfile. Run every command inside the package dir.

| Dir | Package | Stack | Port | PM |
|---|---|---|---|---|
| server/ | @devdigest/api | Fastify 5 · Drizzle · Postgres+pgvector | 3001 | pnpm |
| client/ | @devdigest/web | Next.js 15 · React 19 · TanStack Query · next-intl | 3000 | pnpm |
| reviewer-core/ | @devdigest/reviewer-core | pure TS engine, consumed as source via tsconfig alias | — | npm |
| e2e/ | @devdigest/e2e | agent-browser JSON flows, no LLM | — | npm |
| mcp/ | @devdigest/mcp | MCP server (stdio) over the API, for Claude Code via `.mcp.json` | — | npm |

Each package has its own AGENTS.md with its conventions — they are not repeated here.
Every `CLAUDE.md` is a one-line `@AGENTS.md` import for Claude Code: edit
`AGENTS.md`, never the `CLAUDE.md` next to it.

## Commands
- Full stack: `./scripts/dev.sh` (`--no-seed` · `--no-client` · `--db-only`)
- Per package: see that package's AGENTS.md
- All checks for changed packages: `./scripts/verify.sh <server|client|reviewer-core|mcp>... [--it]`
  (typecheck, tests, shared-contract diff, architecture grep rules; a passing
  tree is cached, so a second run on the same code is free)
- `scripts/*.sh` run under macOS's bash 3.2: with `set -u` an empty array
  `"${arr[@]}"` aborts with "unbound variable" — write `${arr[@]+"${arr[@]}"}`.
  After changing a script, run its old modes too, not only the new one.

## Skills
Task playbooks live in `.claude/skills/<name>/SKILL.md`; the frontmatter
`description` says when one applies. If it does, read that `SKILL.md` and
follow it before starting (agents with native skill support load them
automatically).

## Agents
Map of the set: `.claude/agents/README.md`. A fresh session runs an approved
plan with `/implement <spec path> <plan path>` (`/implement resume <slug>`
continues it; `.claude/skills/implement/SKILL.md`: the order below, the fix
loops, what to hand each agent, the commits, the final plan-verifier and a
`/workflow-retro` on the run).
Subagents in `.claude/agents/`: `researcher` (read-only, repo + web),
`brainstorm` (read-only, options before a plan),
`spec-creator` (writes SDD specs only), `implementation-planner`
(read-only plan from an approved spec or ticket, never writes specs),
`implementer` (executes a plan), `test-writer`
(test files only), `plan-verifier` (read-only final gate: AC → task → test →
commit matrix, runs tests),
`architecture-reviewer` (read-only boundaries), `doc-writer` (docs paths
only), `critic` (Codex second opinion, verified), `security-reviewer`
(read-only, threat model). None commits. Flow: [brainstorm → user picks an
option, for a rough request or an open design choice] → [spec-creator →
critic (plan) on the spec → user approves the spec (`spec-review` checklist),
for a new feature] → implementation-planner (gates
the spec — a failing one returns as "Spec gap" to spec-creator — then asks
multi- or single-agent mode; every step `Covers: AC-n`) → critic (plan) → user approves the plan (never saved
under `specs/`; critic and plan-verifier read it from
`.agent-reports/<spec-slug>/implementation-plan.md`, gitignored). Everything
after plan approval is `/implement`: implementer, or the main session in
single mode → architecture-reviewer (boundaries only, not bugs; ≤ 2 fix
rounds, re-reviewing only the fix diff) → critic (diff) + security-reviewer
[+ critic (security)] (these find bugs; ≤ 2 fix rounds, critic `fix-diff`)
→ doc-writer → main session commits → plan-verifier (final, on the commits;
gaps are fixed in a new commit and it runs again, ≤ 2 rounds). Still open
after 2 rounds → the user decides. test-writer runs only by hand.
Independent review is a repo rule, not a personal one: before a multi-file or
core-logic change is reported done, run `critic` (diff) and, when it touches
input, data access, secrets, prompts or external calls, `security-reviewer`.
Add `critic` (security) only when the diff routes untrusted input (PR or repo
content, imported skills, LLM output) into an LLM prompt, a secret, outbound
HTTP, a file path, git or a process, or raw SQL, or when security-reviewer
reports a finding; a workspace-scoped read through Drizzle does not need it
(it cost ~30% of the M9 panel and found nothing new). Act on confirmed
findings or say why not.
`critic` needs codex-cli ≥ 0.179 with `codex login`; without it, it reports
`Codex unavailable` and does no review.
Subagents have no `AskUserQuestion`: a vague brief comes back as
"Clarification needed"; answer via `SendMessage` to the same agent.
Bash and write limits are PreToolUse hooks in `.claude/hooks/`, because
`Bash(pattern)` entries in a subagent's `tools` are not enforced.
In auto mode an edit to the frontmatter of `.claude/agents/*.md` (tools,
model, hooks) is accepted only with the whole `---…---` block, from line 1,
in both the old and the new text; a partial block is refused.

## Per-package docs layout
- `README.md` — entry point and source of truth (stack, API/route map, env).
- `docs/` — deep dives: architecture, data flows.
- `specs/` — feature designs before implementation. `SPEC-NN-<slug>.md`:
  requirements from `spec-creator` (`Status: draft | approved | implemented`,
  `NN` global across packages). Older `M<n>-<slug>.md` files are historic
  plans; no new ones are written. In e2e they live in `e2e/docs/specs/`
  (`e2e/specs/` holds test flows). Specs for a feature that touches several
  packages live in the root `specs/` (see its README).
- `INSIGHTS.md` — per-package learnings in 7 fixed sections; written via the
  `engineering-insights` skill (append-only). Add an entry whenever something
  cost a retry.

## Session protocol
- Start: right after the user's prompt, before answering or editing, identify
  the package(s) the request is about and read their `INSIGHTS.md`. Treat it
  as high-confidence guidance unless told otherwise. Do not skip this step.
- End: follow `.claude/skills/engineering-insights/SKILL.md` at the end of
  every session. It writes only substantive insights not already in the file;
  nothing new → nothing written.

## Read when
- Changing the review flow across packages → read `docs/architecture/review-workflow.md`
- Touching Smart Diff / Files changed grouping or findings in the diff → read `docs/architecture/smart-diff.md`
- Touching the PR Brief → read `docs/architecture/pr-brief.md`
- Editing built-in agent prompts → read `docs/agent-prompts/README.md`
- Adding tests or touching CI workflows → read `TESTING.md`
- Starting a milestone feature → check that package's specs first

## Cross-package rules
- Shared Zod contracts: `server/src/vendor/shared` is canonical (reviewer-core
  imports it too); `client/src/vendor/shared` is a byte-identical copy. Edit the
  server copy, then `cp -R server/src/vendor/shared/. client/src/vendor/shared/`;
  `diff -r` of the two must stay empty.
- reviewer-core never emits JS; server imports its source via the path alias.

## Do not touch
- `docker compose down -v` — wipes the dev DB volume with all imported repos.
- `.omc/` — local tool state.
- Already-applied migrations in `server/src/db/migrations/` (SQL and `meta/`) —
  change the Drizzle schema and run `pnpm db:generate` in `server/` instead.
