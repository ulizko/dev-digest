# Agents

Project subagents for Claude Code. This file is the map; each agent's rules
live in its own `.md`. The main session orchestrates them and is the only one
that commits.

```
request ─▶ researcher (optional: facts from repo / web)
        ─▶ brainstorm (optional: rough request or open design choice) ─▶ user picks an option
        ─▶ spec-creator (new feature: what and why) ∥ researcher × ≤4 (one per question)
             ─▶ blocking questions ─▶ user ─▶ draft spec, open points as [NEEDS CLARIFICATION]
             ─▶ critic (plan) on the spec ─▶ all closed, spec-review checklist passes ─▶ user approves
             saved as <pkg>/specs/SPEC-NN-<slug>.md, or specs/ at the root when several packages
        ─▶ implementation-planner (how and in what order) ─▶ entry gate on the spec
             fails ─▶ Spec gap ─▶ back to spec-creator · passes ─▶ mode question (multi / single) ─▶ user
             ─▶ Implementation Plan (.agent-reports/<spec-slug>/implementation-plan.md) ─▶ critic (plan) ─▶ user approves
        ═══ /implement <spec> <plan> (or resume <slug>) runs everything below ═══
        ─▶ implementer, or the main session in single mode
             ─▶ code + tests + Implementation Report
        ─▶ architecture-reviewer (boundaries only, not bugs)            ⟲ ≤ 2 fix rounds
             local → main session / implementer · design → implementation-planner amends
             those steps → user approves · re-review: previous report + git diff <before> <after>
        ─▶ critic (diff) ∥ security-reviewer [∥ critic (security)]   ← the bug hunt  ⟲ ≤ 2 fix rounds
             re-review: critic fix-diff on git diff <before> <after>
        ─▶ doc-writer ─▶ docs + Documentation Report
        ─▶ main session commits after user approval
        ─▶ plan-verifier (final, read-only) ─▶ matrix AC → task → test → commit   ⟲ ≤ 2 rounds
             gaps → implementer (code and tests) → new commit → fresh plan-verifier run
        still open after 2 rounds → the user decides: accept with a reason, replan, stop
```

architecture-reviewer runs before the bug hunt: its fixes move code between
layers, so a bug review before them would review code that no longer
exists. Bug fixes are local; the boundaries they could break are caught by
`./scripts/verify.sh --rules`, which runs after every fix round. A fix
round's re-review sees only `git diff <before> <after>` of two
`scripts/tree-snapshot.sh` hashes, not the whole diff again. plan-verifier
runs last, on the committed work: its matrix needs the commit of every AC.
test-writer is not in the `/implement` run (the implementer writes each
step's tests); run it by hand for code without tests.
security-reviewer (Claude) and critic in `security` mode (Codex) review the
same diff independently; neither sees the other's report. critic (security)
runs only when the diff routes untrusted input into a prompt, secret,
outbound call, file path, git, a process or raw SQL, or as a follow-up when
security-reviewer reports a finding (rule in the root `AGENTS.md`).

When run by hand, test-writer comes after the implementer, not before: the implementer already
writes each step's tests, tests written first would break "every step leaves
the package compiling", and test-writer cannot touch source to add stubs. Its
value is a second agent, one that did not write the code, covering the gaps.

## Catalog

| Agent | Responsibility | Model | Tools | Writes files | Input | Output |
|---|---|---|---|---|---|---|
| [researcher](researcher.md) | Answer one concrete question from the repo or external sources | `sonnet` | Read, Grep, Glob, Bash (read-only hook), WebSearch, WebFetch | no | question + scope (package, library, version) | Repository / External research report |
| [brainstorm](brainstorm.md) | Turn a rough request into 2–3 approaches with trade-offs and the questions only the user can answer; no steps, no code | `opus`, `effort: medium` | Read, Grep, Glob, Bash (read-only hook) | no | raw request, ticket text, prototype | Options Brief (text) |
| [spec-creator](spec-creator.md) | Turn a request and the user's design sources into an SDD spec (what and why) with EARS acceptance criteria; six clarification categories, blocking questions first, the rest as `[NEEDS CLARIFICATION]`; code and doc research delegated to parallel researchers | `opus`, `effort: medium`; preloads 6 skills | Read, Grep, Glob, Bash (read-only hook), Write, Edit, WebFetch, Agent (researcher only, prompt rule), devdigest MCP read tools (`list_agents`, `get_findings`, `get_conventions`, `get_blast_radius`) | spec file only (prompt rule, no hook) | request + design sources (text, Figma frames passed by the caller, screenshots, links, code) | Clarification needed, then a `draft` spec |
| [implementation-planner](implementation-planner.md) | Gate the spec (approved, six-item checklist, no open `[NEEDS CLARIFICATION]`), settle multi- or single-agent mode, then plan how and in what order, every step `Covers: AC-n`; never clarifies requirements, never writes specs | `opus`, `effort: medium` | Read, Grep, Glob, Bash (read-only hook) | no | approved spec path or ticket with ACs, `mode: multi\|single` if known | Spec gap or Mode needed, then Implementation Plan (text; main session saves it to `.agent-reports/`, never `specs/`) |
| [implementer](implementer.md) | Execute an approved plan in `client/` and `server/` (and other packages), verify own changes | `sonnet`, `effort: medium` | Read, Edit, Write, Grep, Glob, Bash (guard hook) | yes, no commits | full approved plan text | code + tests in the working tree, Implementation Report |
| [test-writer](test-writer.md) | Add tests for behaviour that has none, UI and backend; report source defects, never fix them | `sonnet` | Read, Edit, Write, Grep, Glob, Bash (verify hook) | test files only | plan or behaviour + files, Implementation Report | test files, Test Report |
| [architecture-reviewer](architecture-reviewer.md) | Check architectural boundaries in a diff (onion, ui-architecture, Next.js server/client, shared contracts) | `sonnet`, `effort: medium`; pass `model: opus` for a cross-package diff over ~15 code files | Read, Grep, Glob, Bash (read-only hook), Write (reports hook) | report file only | diff scope (uncommitted or base ref), optional plan | Architecture Review |
| [plan-verifier](plan-verifier.md) | Final read-only gate on committed work: matrix AC → task → test → commit, every plan item, re-run the plan's checks; gaps only, no advice | `sonnet`, `effort: low` | Read, Grep, Glob, Bash (verify hook) | no (report returned as text) | spec path + plan text, Implementation Report, base ref of the implementation commits | Plan Verification |
| [doc-writer](doc-writer.md) | Turn a plan, report or diff into docs with Mermaid diagrams in the right section | `sonnet` | Read, Edit, Write, Grep, Glob, Bash (read-only hook) | docs paths only | material + feature | docs, Documentation Report |
| [critic](critic.md) | Independent second model: run Codex on a plan, a diff or a security pass, then verify each Codex finding against the code | `sonnet` (Codex does the review) | Read, Grep, Glob, Bash (codex hook), Write (reports hook) | report file only | mode `plan\|diff\|security` + spec path or diff scope | Critic Report |
| [security-reviewer](security-reviewer.md) | Trace untrusted input to sinks in a diff with the DevDigest threat model | `opus`, `effort: high` | Read, Grep, Glob, Bash (read-only hook), Write (reports hook) | report file only | diff scope (uncommitted or base ref) | Security Review |

All eleven: no `AskUserQuestion` (Claude Code removes it from subagents),
no commits. Only spec-creator has the `Agent` tool, to fan out researchers;
`Agent(researcher)` is ignored in a subagent's `tools` (it works only for
`claude --agent`), so "researcher only" is a prompt rule. Nesting stops at
three levels below the main session (docs, checked 2026-12-22).

## Guard hooks

| Hook | Used by | Allows / blocks |
|---|---|---|
| [`../hooks/readonly-bash.sh`](../hooks/readonly-bash.sh) | researcher, brainstorm, spec-creator, implementation-planner, architecture-reviewer, security-reviewer, doc-writer (Bash) | allows one `rg` / `grep` / `ls` / `git log\|show\|blame\|grep\|ls-files\|diff` per call, or `./scripts/verify.sh --rules`; blocks pipes, redirects, `;`, `&&`, `$(...)`, `--output`, `--ext-diff`, `rg --pre`, `git grep -O` |
| [`../hooks/verify-bash.sh`](../hooks/verify-bash.sh) | test-writer, plan-verifier | everything `readonly-bash.sh` allows, plus `cd server\|client && pnpm typecheck\|test\|exec vitest run …`, `cd reviewer-core\|mcp && npm test\|run typecheck`, `diff -r` of the shared contracts, `./scripts/verify.sh <pkg>... [--it]` (optional colima `DOCKER_HOST` prefix); blocks `-u`, `--update`, `--watch`, `--ui`, `--coverage`, `--outputFile`, chained commands |
| [`../hooks/write-scope.sh`](../hooks/write-scope.sh) `tests` | test-writer (Edit/Write) | allows only `server\|reviewer-core\|mcp/test/**/*.ts` and `client/src/**/*.test.ts(x)` |
| [`../hooks/write-scope.sh`](../hooks/write-scope.sh) `docs` | doc-writer (Edit/Write) | allows only `README.md`, `AGENTS.md`, `TESTING.md`, `docs/architecture\|experiments/*.md`, `<pkg>/docs/**/*.md`; blocks `INSIGHTS.md`, `CLAUDE.md`, `specs/`, `docs/agent-prompts\|skills\|superpowers/` |
| [`../hooks/codex-bash.sh`](../hooks/codex-bash.sh) | critic | everything `readonly-bash.sh` allows, plus `codex --version`, `codex login status`, `sleep <1-170>` (to wait on a Codex run Bash moved to the background), `codex review --uncommitted\|--base <ref>\|--commit <sha> -c model="gpt-6.2-sol\|gpt-6.3-astra" < /dev/null [2>/dev/null]` and `codex exec --sandbox read-only --skip-git-repo-check -m gpt-6.2-sol\|gpt-6.3-astra "<prompt>" < /dev/null [2>/dev/null]`; the prompt may not contain `$`, backticks, quotes or backslashes; blocks other sandboxes, `--full-auto`, other models, a ref starting with `-`, any other redirect |
| [`../hooks/write-scope.sh`](../hooks/write-scope.sh) `reports` | architecture-reviewer, security-reviewer, critic (Write) | allows only `.agent-reports/**/*.md` (gitignored) |
| [`../hooks/implementer-guard.sh`](../hooks/implementer-guard.sh) | implementer | blocks `git commit/push/reset/checkout/switch/restore/rebase/merge/stash/clean`, `docker compose down`, Edit/Write in `server/src/db/migrations/` and `.omc/` |

Bash limits are hooks because `Bash(pattern)` entries in a subagent's
`tools` are not enforced (checked 2026-12-18: `ls` ran under
`Bash(git log:*)`). All write scopes block paths outside the project,
`..`, `.claude/`, `.omc/`, `node_modules/` and `server/clones/`. The
implementer guard is a denylist and `verify-bash.sh` runs package scripts
(`pnpm test`): guardrails, not a sandbox.

## Artifacts

| Artifact | Produced by | Consumed by | Key sections |
|---|---|---|---|
| Research report | researcher | caller | Answer + confidence · Findings with evidence (`file:line` or quote + URL + date) · References / Sources · Not found |
| Options Brief | brainstorm | user (picks an option), spec-creator | Problem · Constraints found (`path:line`) · Options (what changes, data, user sees, +/−, size) · Recommendation · Questions for the user · Out of scope |
| Spec | spec-creator | user (approval), implementation-planner, critic (plan), plan-verifier | `Spec ID` · `Status` · `Supersedes` · Problem and user · Goals / Non-goals · User stories (`US-n → AC-n`) · Acceptance criteria (EARS, stable `AC-n`, `observable:` test or `manual`, `### Traceability` AC → story · edge case · NFR) · Edge cases (`EC-n` → AC, `accepted: no handling` or `[NEEDS CLARIFICATION]`) · Non-functional requirements (`NFR-n`, number + unit + condition, `observable:`) · Inputs and provenance (`### Contracts`) · Untrusted inputs · Open questions (every inline `[NEEDS CLARIFICATION]`, then `Proposal:` lines) · `## Changelog` after an approved edit |
| Implementation Plan | implementation-planner | user (approval), implementer or main session, plan-verifier | `Spec` · `Mode` · AC coverage (`AC-n` → steps → test) · Affected modules · Constraints with `path:line` · Skills for implementer · Steps (`Covers: AC-n`, files, change, skills, test, Verify command) · Agent routing (by mode) · Contracts/migrations · Test plan · Risks · For architecture/security review · Decisions |
| Spec gap | implementation-planner | main session → spec-creator | checklist item · `AC-n` / section · what is wrong (`path:line` when the code is the reason) |
| Implementation Report | implementer | caller, reviewers | Status `done\|partial\|blocked` · Steps · Files changed · Skills applied (quoted checklist item) · Verification (command + result) · Plan deviation · Not done · For architecture/security review |
| Test Report | test-writer | caller, plan-verifier | Status · Tests added (covers, catches which regression) · Existing tests changed · Skills applied · Verification · Source defects / blockers · Not covered |
| Architecture Review | architecture-reviewer | caller → implementer | Verdict `PASS\|FINDINGS` · Findings table (Severity Important/Nit/Pre-existing, File:Line, Rule, Issue, Evidence, Smallest fix) · Dimensions checked (module boundaries, dependencies, contracts, coupling, data flow, prompt assembly) · Skills applied · Not checked |
| Plan Verification | plan-verifier | caller → implementer / test-writer | Verdict `COMPLETE\|GAPS\|BLOCKED` with status counts · traceability matrix (AC → task → test → commit) and per-item tables (Steps, Test plan) with status `PASS\|PARTIAL\|MISSING\|UNVERIFIABLE` + evidence · Scope · Gaps |
| Critic Report | critic | caller → user (plan) / implementer (diff) | Codex version + model · Verdict counts · table (Codex severity, File:Line, claim, Confirmed\|Rejected\|Unverified, evidence) · Noticed, not from Codex — or `Codex unavailable` |
| Security Review | security-reviewer | caller → implementer | Verdict `PASS\|FINDINGS` · Findings (Confidence HIGH/MEDIUM, sink, File:Line, source → sink path, impact, smallest fix) · Guards checked and holding · Pre-existing · Not checked |
| Documentation Report | doc-writer | caller | Files written (Diátaxis type) · Diagrams · Claims checked (`file:line`) · Follow-ups |
| Clarification needed | any agent | caller → user | ≤5 questions with options + forced assumption |

Reviewers (architecture-reviewer, security-reviewer, critic)
write the full artifact to `.agent-reports/<feature>/<agent>.md` and return
only the verdict, one line per problem and the path, so a long table does
not pass through the caller's context. plan-verifier is read-only and
returns its report as text, PASS rows one line each. Open the file when the user asks for
the full tables. Reports live outside `.claude/`: Claude Code treats any
write there as a sensitive file and asks for permission each time, even
under an allowlist (checked 2026-12-20). Every reviewer collects the diff with
`git diff <scope> -- . ':!*migrations/meta/*' ':!*-lock.*'`: the Drizzle
snapshot was 61 % of the M7 diff.

## Checks: `scripts/verify.sh`

`./scripts/verify.sh <server|client|reviewer-core|mcp>... [--it]` runs the
package typecheck and tests, the shared-contract diff and five architecture
grep rules, and prints one line per check (failing ones with the error
lines and a log path). A passing run is cached by the working-tree hash
(`git write-tree` on a temporary index, untracked files included) in
`.agent-reports/verify/`: implementer runs it last, and plan-verifier,
test-writer or the main session on the same tree get `cached:` instead of a
second run of the same suites. Failures are never cached, and neither is a
suite where every test was skipped (integration tests without Docker print
`SKIP`, not `PASS`). The key is the git tree, so a change only in ignored
files (`node_modules` without a lockfile change) does not invalidate it. `--rules` runs only
the grep rules (read-only; architecture-reviewer uses it). Rules that the
legacy modules still break (`drizzle` outside `repository.ts`,
`.parse(req.body)` in handlers) are not in it: they would flag old code on
every run.

`./scripts/verify.sh <one package> --files <test files>` is the per-step
check: typecheck plus only the named test files, same one-line output. It
always runs, neither reads nor writes the cache (a cached unit run excludes
`*.it.test.ts`, so it cannot stand for them), and refuses a path that does
not exist (vitest would treat it as a filter that matches nothing). Plans use it as each step's `Verify:`, so the implementer never
reads raw vitest output. A bare `cd server && pnpm test` also runs the
`*.it.test.ts` files; when `docker info` answers through a colima context
but testcontainers has no `DOCKER_HOST`, they fail instead of skipping
(13 files, ~280 lines, measured 2026-12-22).

## One implementer for sequential work

Give the whole plan to one implementer when its parts depend on each other
(backend contracts before the client that uses them). On M7 a second
implementer for the client re-read the spec and the contracts for 70k
tokens. Split only parts that can run in parallel, each with its own files.
Changes of one or two files are cheaper in the main session than in any
agent.

## Interview mode

A vague brief (no concrete question, no acceptance criteria, unclear scope)
returns only a `Clarification needed` block. The caller asks the user, then
sends the answers to the **same** agent with `SendMessage` so it keeps its
context. Agents also stop and ask mid-task at a fork the brief does not
decide (implementer: `Plan deviation`).

## Skills

Among the code-facing agents only implementation-planner preloads `onion-architecture` and `ui-architecture`: it
plans across packages and must place every step. test-writer and
architecture-reviewer read them on demand — `onion-architecture` for
`server/` and `reviewer-core/` paths, `ui-architecture` for `client/` — so a
one-package change does not load the other package's rules. Any other skill is chosen per path from the routing table in
[`../skills/pr-self-review/SKILL.md`](../skills/pr-self-review/SKILL.md)
("Route paths to skills"): implementation-planner lists it under "Skills for
implementer". The implementer reads only the skills the plan lists for its
steps, only the `INSIGHTS.md` lines the plan cites or that `rg` finds for
its paths, and does not re-check the routing table: the planner already
distilled them, and re-reading them was the implementer's largest fixed
cost (each parallel implementer paid it again). It reports the skills under
"Skills applied". implementer and architecture-reviewer run at `effort: medium`, plan-verifier (mechanical: matrix, commands, grep) at `effort: low` (set 2026-12-22, not
yet measured: compare `subagent_tokens` against earlier runs). researcher uses no skills (`Skill` disallowed).

test-writer also reads `react-testing-library` for client tests via the
routing table; architecture-reviewer reads `next-best-practices` for
`client/src/app/**`. plan-verifier preloads none: it
only checks that the plan's skills appear in "Skills applied". doc-writer
preloads `mermaid-diagram`. security-reviewer preloads `security` (OWASP,
generic) and carries the DevDigest threat model in its own prompt. critic
preloads none: the review is Codex's; on a spec its prompt points Codex at
`spec-review`. spec-creator and implementation-planner preload
`spec-review` (the spec checklist and change rules, one copy for the
self-check, the gate, critic and approval). spec-creator also preloads six
skills as project knowledge, not coding guides: `onion-architecture` (module
boundaries), `ui-architecture` (UI and UX; the course's
`frontend-architecture`), `security` (untrusted input, security NFRs),
`mermaid-diagram` (flow diagrams), `zod` (contract shapes) and
`engineering-insights` (where module traps are written down). The spec's
Untrusted inputs, Inputs and provenance and contract parts depend on
`security`, `onion-architecture` and `zod`: keep them.

## Codex (critic)

critic is the only agent that needs a tool outside the repo, so it works the
same on any machine that has it and fails loudly on one that doesn't:

- Needs codex-cli ≥ 0.179 (`npm i -g @openai/codex`) and `codex login`
  (ChatGPT account). Slugs: `gpt-6.2-sol` (typical diff), `gpt-6.3-astra`
  (plans, security, large or cross-package diffs); moved from the legacy
  gpt-5.6 family on 2026-12-21. Bare aliases (`gpt-6`) are not valid on
  ChatGPT auth.
- Errors: "requires a newer version of Codex" → upgrade the CLI; "not
  supported when using Codex with a ChatGPT account" → wrong slug or a CLI
  too old for the family (0.144.4 rejected every 6.x slug this way;
  0.179.0 runs them) — upgrade before calling a slug unavailable; "You've
  hit your usage limit" → wait for the reset time it names.
- `codex review` rejects a custom prompt together with `--uncommitted`,
  `--base` or `--commit` (checked on 0.144.4), so focused passes (plan,
  security) use `codex exec --sandbox read-only`.
- Codex prints its progress log on stderr and only the final answer on
  stdout; critic drops stderr so the log does not fill its context.
- Without Codex, critic returns `Codex unavailable` and does no review. A
  same-model review would not be an independent check; security-reviewer
  still runs.

## Sources behind implementation-planner and implementer

Anthropic docs, fetched 2026-12-18 (pages carry no publication date).
SA = [Subagents](https://code.claude.com/docs/en/sub-agents),
BP = [Best practices](https://code.claude.com/docs/en/best-practices),
SK = [Skills](https://code.claude.com/docs/en/skills),
SAB = [Skill authoring best practices](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices).

| Rule | Source | Applied in |
|---|---|---|
| Least privilege via the `tools` allowlist — enforced, not requested in the prompt | BP, SA | implementation-planner `tools` (no write tools); implementer `tools` |
| Any Bash can change files; a read-only agent needs Bash restricted | SA | implementation-planner → `readonly-bash.sh` |
| `hooks` is a supported subagent frontmatter field | SA | both agents' `hooks:` |
| Omit `Agent` from `tools` to stop nested subagents (default depth 3) | SA | both agents' `tools` |
| `skills:` injects full skill content at startup; every loaded line is a recurring token cost | SA, SK | implementation-planner preloads the two architecture skills and `spec-review`, spec-creator six project-knowledge skills and `spec-review`; every other agent reads skills per path on demand |
| `description` decides delegation; keep it short, details in the body | SA | both `description:` fields (what, when, what to hand over) |
| Subagent starts with an isolated context | SA | self-contained plan: files, test and Verify command per step |
| `AskUserQuestion` is removed from subagents | SA | interview via the caller (`Clarification needed`) |
| Brief = objective, output format, tools/sources, task boundaries | [Multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system) (2025-06-13) | each agent's "Hard rules", reading list and "Output" section |
| Model per role; `effort` controls reasoning depth | SA, BP | implementation-planner `opus` + `effort: medium` (role choice is our judgement; `high` cost 230k tokens on M7 for a plan that pre-wrote code); implementer `sonnet` |
| Give a pass/fail check and ask for evidence (command + output) | BP | plan `Verify:` per step and Test plan; implementer Self-check, Verification, "never write pass for a command you did not run" |
| Review in a separate fresh-context agent, against the spec | BP | neither agent reviews architecture/security; both hand concerns to reviewers |
| Plan in a structured format → validate → execute → verify | SAB | plan format with acceptance criteria; Verify after each step; `Plan deviation` stop |
| Simplest solution; orchestrator–workers | [Building effective agents](https://www.anthropic.com/engineering/building-effective-agents) (2024-12-19) | "Plan only what was asked"; "the plan is the contract"; main session orchestrates |

Our own design (no external source): report and plan templates, the
`Clarification needed` / `Plan deviation` blocks, the hook rules, and the
project rules taken from `AGENTS.md` (shared-contract copy, `db:generate`,
no commits, `.omc/`).

## Sources behind test-writer, architecture-reviewer, plan-verifier, doc-writer

Fetched 2026-12-20 by three independent researcher runs; Anthropic doc pages
carry no date. CR = Code Review docs
([overview](https://code.claude.com/docs/en/code-review.md),
[reviews](https://code.claude.com/docs/en/code-review-pull-requests.md),
[customize](https://code.claude.com/docs/en/code-review-customize.md)) and
[blog](https://claude.com/blog/code-review) (2026-03-09).

| Rule | Source | Agent → applied in |
|---|---|---|
| "Give Claude something it can run that comes back pass or fail"; evidence = the command and its output | BP | test-writer, plan-verifier → `verify-bash.sh`; Verification / Test plan rows with output tail |
| Review against the spec: "check every requirement is implemented and the listed edge cases have tests, report gaps that affect correctness and skip style" | BP | plan-verifier → role, per-item tables, Gaps only, no advice |
| "A reviewer that's asked to find problems will always find *something*" | BP | architecture-reviewer, plan-verifier → zero findings / gaps is valid; PASS / COMPLETE verdicts |
| Reviewer subagent with `tools: Read, Grep, Glob`, "You're reviewing code you didn't write", fresh context | BP | architecture-reviewer, plan-verifier → no Write/Edit; separate agents after implementer |
| Keep CLAUDE.md/AGENTS.md short; link to docs | BP | doc-writer → one "Read when" pointer at most |
| Tools allowlist; Bash can still change files; PreToolUse hook exit 2; `permissionMode` is overridden by the parent's mode | SA | all four → `tools` + hooks, no `permissionMode` |
| "It is unacceptable to remove or edit tests because this could lead to missing or buggy functionality." | [Effective harnesses for long-running agents](https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents) (2025-11-26) | test-writer → never delete/skip/weaken tests; "Existing tests changed" section |
| find → verify → rank; read-only, no build/run; Important / Nit / Pre-existing; `File:Line` table with why; "behavior claims need a file:line citation in the source, not an inference from naming"; at most five nits; don't report what CI enforces | CR | architecture-reviewer → Method, findings table, hard rules; doc-writer → "Claims checked" |
| "The more your tests resemble the way your software is used, the more confidence they can give you"; `getByRole` first, `getByTestId` last; `findBy` for async | Testing Library [principles](https://testing-library.com/docs/guiding-principles/), [queries](https://testing-library.com/docs/queries/about/#priority), [async](https://testing-library.com/docs/dom-testing-library/api-async/) | test-writer → client row of the layer table |
| Restore mocks; `stubGlobal`/`stubEnv`/`setSystemTime` don't auto-reset; `vi.mock` is hoisted | [Vitest mocking](https://vitest.dev/guide/mocking.html) | test-writer → Vitest rules |
| Real Postgres via testcontainers | [Testcontainers PostgreSQL](https://node.testcontainers.org/modules/postgresql/) | test-writer → `.it.test.ts` row |
| "source code dependencies can only point inwards"; simple data crosses boundaries | [The Clean Architecture](https://blog.cleancoder.com/uncle-bob/2012/08/13/the-clean-architecture.html) (2012) | architecture-reviewer → onion checklist routing |
| The inside must not leak outside; adapters at the edge | [Hexagonal architecture](https://alistair.cockburn.us/hexagonal-architecture/) | architecture-reviewer → port/adapter checks via onion-architecture |
| Server components by default; a `'use client'` file pulls its imports into the client bundle; secrets server-side | [Next.js server and client components](https://nextjs.org/docs/app/getting-started/server-and-client-components) (2026-11-25) | architecture-reviewer → Next.js rules, narrowed to this repo's client-data convention |
| Four doc types, the compass, don't mix types | [Diátaxis](https://diataxis.fr/start-here/), [compass](https://diataxis.fr/compass/) | doc-writer → placement table "Type" column |
| Docs as code | [Write the Docs](https://www.writethedocs.org/guide/docs-as-code/) | doc-writer → docs in repo paths, reviewed in the diff |
| Descriptive links, sentence-case headings, numbered steps | [Google style highlights](https://developers.google.com/style/highlights) | doc-writer → hard rules |
| GitHub renders Mermaid at a pinned version; C4: only levels that add value | [GitHub diagrams](https://docs.github.com/en/get-started/writing-on-github/working-with-advanced-formatting/creating-diagrams), [Mermaid syntax](https://mermaid.js.org/intro/syntax-reference.html), [C4](https://c4model.com/diagrams) | doc-writer → core diagram types only, ≤ ~20 nodes |

Our own design (no primary source found): test-writer may not edit source;
"README is the source of truth, link don't copy" (a project rule from root
`AGENTS.md`); report templates; write-scope path globs; the doc placement
table; models per role (implementation-planner and security-reviewer `opus`, the rest `sonnet`; architecture-reviewer was `opus` until the grep rules moved into `scripts/verify.sh`).
Not in scope, possible follow-up: deterministic boundary lint
(dependency-cruiser, eslint-plugin-boundaries).

## Testing an agent

Agent definitions load at session start. Check one headlessly from the repo
root with a narrow session allowlist, e.g.:

```bash
claude -p "Dispatch the 'implementation-planner' subagent with: '<probe>'. Print its reply verbatim." \
  --model claude-haiku-4-5 --allowedTools "Agent,Bash(rg:*),Bash(cat:*)"
```

A command the session allows but the agent's hook blocks proves the hook
works. `claude -p` stops background subagents 10 minutes after its last turn;
a critic probe in `plan` or `security` mode (Codex `gpt-6.3-astra`, often over 10
minutes) needs `CLAUDE_CODE_PRINT_BG_WAIT_CEILING_MS=0` in front of it.
Prefer this narrow allowlist to `--permission-mode bypassPermissions`.
A write-scope probe that succeeds leaves its file behind: delete it and
check `git status --porcelain`. Hook scripts can also be probed directly:
`jq -n --arg c 'touch x' '{tool_input:{command:$c}}' | .claude/hooks/readonly-bash.sh; echo $?`.
