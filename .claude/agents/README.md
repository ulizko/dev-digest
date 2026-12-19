# Agents

Project subagents for Claude Code. This file is the map; each agent's rules
live in its own `.md`. The main session orchestrates them and is the only one
that commits.

```
request ─▶ researcher (optional: facts from repo / web)
        ─▶ planner ─▶ Development Plan ─▶ user approves ─▶ saved to <pkg>/specs/M<n>-<slug>.md
        ─▶ implementer ─▶ code + tests + Implementation Report
        ─▶ separate architecture / security review (not these agents)
        ─▶ main session commits after user approval
```

## Catalog

| Agent | Responsibility | Model | Tools | Writes files | Input | Output |
|---|---|---|---|---|---|---|
| [researcher](researcher.md) | Answer one concrete question from the repo or external sources | `sonnet` | Read, Grep, Glob, Bash (read-only hook), WebSearch, WebFetch | no | question + scope (package, library, version) | Repository / External research report |
| [planner](planner.md) | Turn a request into an executable Development Plan | `opus`, `effort: high` | Read, Grep, Glob, Bash (read-only hook) | no | request, ticket text, spec | Development Plan (text; caller saves it) |
| [implementer](implementer.md) | Execute an approved plan in `client/` and `server/` (and other packages), verify own changes | `sonnet` | Read, Edit, Write, Grep, Glob, Bash (guard hook) | yes, no commits | full approved plan text | code + tests in the working tree, Implementation Report |

All three: no `Agent` tool (no nested subagents), no `AskUserQuestion`
(Claude Code removes it from subagents).

## Guard hooks

| Hook | Used by | Allows / blocks |
|---|---|---|
| [`../hooks/readonly-bash.sh`](../hooks/readonly-bash.sh) | researcher, planner | allows one `rg` / `grep` / `ls` / `git log\|show\|blame\|grep\|ls-files` per call; blocks pipes, redirects, `;`, `&&`, `$(...)`, `--output`, `rg --pre`, `git grep -O` |
| [`../hooks/implementer-guard.sh`](../hooks/implementer-guard.sh) | implementer | blocks `git commit/push/reset/checkout/switch/restore/rebase/merge/stash/clean`, `docker compose down`, Edit/Write in `server/src/db/migrations/` and `.omc/` |

Bash limits are hooks because `Bash(pattern)` entries in a subagent's
`tools` are not enforced (checked 2026-12-18: `ls` ran under
`Bash(git log:*)`). The implementer guard is a denylist: a guardrail, not a
sandbox.

## Artifacts

| Artifact | Produced by | Consumed by | Key sections |
|---|---|---|---|
| Research report | researcher | caller | Answer + confidence · Findings with evidence (`file:line` or quote + URL + date) · References / Sources · Not found |
| Development Plan | planner | user (approval), implementer | Acceptance criteria · Affected modules · Constraints with `path:line` · Skills for implementer · Steps (files, change, skills, test, Verify command) · Contracts/migrations · Test plan · Risks · For architecture/security review |
| Implementation Report | implementer | caller, reviewers | Status `done\|partial\|blocked` · Steps · Files changed · Skills applied (quoted checklist item) · Verification (command + result) · Plan deviation · Not done · For architecture/security review |
| Clarification needed | any agent | caller → user | ≤5 questions with options + forced assumption |

## Interview mode

A vague brief (no concrete question, no acceptance criteria, unclear scope)
returns only a `Clarification needed` block. The caller asks the user, then
sends the answers to the **same** agent with `SendMessage` so it keeps its
context. Agents also stop and ask mid-task at a fork the brief does not
decide (implementer: `Plan deviation`).

## Skills

planner and implementer preload the same two skills — `onion-architecture`
and `ui-architecture` — so the plan and the code follow the same placement
rules. Any other skill is chosen per path from the routing table in
[`../skills/pr-self-review/SKILL.md`](../skills/pr-self-review/SKILL.md)
("Route paths to skills"): the planner lists it under "Skills for
implementer", the implementer reads that `SKILL.md` before coding and reports
it under "Skills applied". researcher uses no skills (`Skill` disallowed).

## Sources behind planner and implementer

Anthropic docs, fetched 2026-12-18 (pages carry no publication date).
SA = [Subagents](https://code.claude.com/docs/en/sub-agents),
BP = [Best practices](https://code.claude.com/docs/en/best-practices),
SK = [Skills](https://code.claude.com/docs/en/skills),
SAB = [Skill authoring best practices](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/best-practices).

| Rule | Source | Applied in |
|---|---|---|
| Least privilege via the `tools` allowlist — enforced, not requested in the prompt | BP, SA | planner `tools` (no write tools); implementer `tools` |
| Any Bash can change files; a read-only agent needs Bash restricted | SA | planner → `readonly-bash.sh` |
| `hooks` is a supported subagent frontmatter field | SA | both agents' `hooks:` |
| Omit `Agent` from `tools` to stop nested subagents (default depth 3) | SA | both agents' `tools` |
| `skills:` injects full skill content at startup; every loaded line is a recurring token cost | SA, SK | both preload only two small architecture skills; the rest read on demand |
| `description` decides delegation; keep it short, details in the body | SA | both `description:` fields (what, when, what to hand over) |
| Subagent starts with an isolated context | SA | self-contained plan: files, test and Verify command per step |
| `AskUserQuestion` is removed from subagents | SA | interview via the caller (`Clarification needed`) |
| Brief = objective, output format, tools/sources, task boundaries | [Multi-agent research system](https://www.anthropic.com/engineering/multi-agent-research-system) (2025-06-13) | each agent's "Hard rules", reading list and "Output" section |
| Model per role; `effort` controls reasoning depth | SA, BP | planner `opus` + `effort: high` (role choice is our judgement); implementer `sonnet` |
| Give a pass/fail check and ask for evidence (command + output) | BP | plan `Verify:` per step and Test plan; implementer Self-check, Verification, "never write pass for a command you did not run" |
| Review in a separate fresh-context agent, against the spec | BP | neither agent reviews architecture/security; both hand concerns to reviewers |
| Plan in a structured format → validate → execute → verify | SAB | plan format with acceptance criteria; Verify after each step; `Plan deviation` stop |
| Simplest solution; orchestrator–workers | [Building effective agents](https://www.anthropic.com/engineering/building-effective-agents) (2024-12-19) | "Plan only what was asked"; "the plan is the contract"; main session orchestrates |

Our own design (no external source): report and plan templates, the
`Clarification needed` / `Plan deviation` blocks, the hook rules, and the
project rules taken from `AGENTS.md` (shared-contract copy, `db:generate`,
no commits, `.omc/`).

## Testing an agent

Agent definitions load at session start. Check one headlessly from the repo
root with a narrow session allowlist, e.g.:

```bash
claude -p "Dispatch the 'planner' subagent with: '<probe>'. Print its reply verbatim." \
  --model claude-haiku-4-5 --allowedTools "Agent,Bash(rg:*),Bash(cat:*)"
```

A command the session allows but the agent's hook blocks proves the hook
works. Prefer this narrow allowlist to `--permission-mode bypassPermissions`.
