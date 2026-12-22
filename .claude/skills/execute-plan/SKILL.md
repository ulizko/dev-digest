---
name: execute-plan
description: Use when the user runs /execute-plan or starts implementing an approved DevDigest Implementation Plan in a fresh session — the orchestration order of implementer, test-writer, reviewers, commit and plan-verifier, and what to hand each agent.
disable-model-invocation: true
---

# Execute an approved plan

The main session orchestrates and is the only one that commits. Arguments:
the spec path and the plan path (`.agent-reports/<spec-slug>/implementation-plan.md`).

## 0. Start

1. Read the spec and the plan. Stop and tell the user if the spec is not
   `Status: approved` or the plan has no `Mode:`.
2. The plan file carries no approval mark (the planner writes `Mode:` while
   drafting). Unless the user's `/execute-plan` message says the plan is
   approved, ask them before any edit, naming the plan path and whether
   `critic` (plan) ran on it.
3. `git status` must be clean. Record the base: `git rev-parse HEAD` →
   `BASE`; plan-verifier needs it for the commit column.

## 1. Implement

- **multi:** follow the plan's "Agent routing". One `implementer` per group
  of dependent steps; parallel implementers only for groups whose files do
  not overlap, all launched in one message. Hand each: the full plan text,
  the spec path, which steps are theirs.
- **single:** run the steps yourself with the implementer's rules: after
  each step `./scripts/verify.sh <pkg> --files <the step's tests>`, never a
  bare `cd server && pnpm test`.
- A `Plan deviation` or `blocked` report: stop, show it to the user; the
  fix goes back to implementation-planner (how) or spec-creator (what).

## 2. Tests for the gaps

Read the Implementation Report's step lines. If any step or `AC-n` has no
test, or an `EC-n` is not exercised: `test-writer` with the plan, the spec
path and the report. No gaps → skip.

## 3. Bug hunt

In one message: `critic` (mode `diff`, `--uncommitted`) and, when the diff
touches input, data access, secrets, prompts or external calls,
`security-reviewer`. Add `critic` (security) only under the root
`AGENTS.md` rule. Fix confirmed findings (yourself for a line or two, else
send them to an implementer), then `./scripts/verify.sh <packages>`.

## 4. Boundaries and docs

`architecture-reviewer` on the uncommitted diff with the plan; fix
confirmed findings. Then `doc-writer` with the plan, the reports and the
feature name.

## 5. Commit

Show the diff stat and the message; commit only after the user's yes. One
commit per concern is fine; all of them sit on top of `BASE`.

## 6. Final gate

`plan-verifier` with the spec path, the plan path, the Implementation and
Test Reports and `BASE`. It returns the matrix AC → task → test → commit.

- `COMPLETE` → set the spec to `Status: implemented`, commit that after the
  user's yes.
- `GAPS` → code gaps to an implementer, test gaps to test-writer, a new
  commit after the user's yes, then plan-verifier again on the same `BASE`.

## 7. Report

Tell the user: commits, the verdict, open findings you did not fix and why,
and each agent's `subagent_tokens` from its completion notice (the cost
record for tuning `effort` and reading rules).

## Hand-off cheat sheet

| Agent | Give it |
|---|---|
| implementer | full plan text, spec path, its steps |
| test-writer | plan, spec path, Implementation Report |
| critic (diff) | mode `diff`, scope `--uncommitted`, feature slug |
| security-reviewer | scope `--uncommitted`, feature slug |
| architecture-reviewer | scope `--uncommitted`, plan path |
| doc-writer | plan, reports, feature name |
| plan-verifier | spec path, plan path, reports, `BASE` |
