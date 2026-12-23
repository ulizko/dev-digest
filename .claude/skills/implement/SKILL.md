---
name: implement
description: Use when the user runs /implement <spec> <plan> or /implement resume <slug> to implement an approved DevDigest spec and Implementation Plan in this session.
disable-model-invocation: true
---

# /implement

Arguments: `<spec path> <plan path>` (the plan lives in
`.agent-reports/<spec-slug>/implementation-plan.md`), or `resume <spec-slug>`.
spec-creator and implementation-planner run before this, by hand; this
command never calls them except to amend plan steps in the architecture
loop. The main session orchestrates and is the only one that commits, every
commit after the user's yes. test-writer is not part of the run: the
implementer writes the tests each plan step names.

## State file

`.agent-reports/<spec-slug>/implement-run.md` (gitignored). Write it at the
start and update it after every step below; `resume` reads it and
continues at `Phase`.

```markdown
# implement-run: <spec-slug>
Spec: <path> · Plan: <path> · Mode: multi|single · BASE: <sha>
Phase: code | arch | bugs | finish | done
Steps: <n> done | blocked … (plan step numbers)
Rounds: arch 0/2 · bugs 0/2 · verifier 0/2
Snapshots: <phase> r<n> before <tree> after <tree>
Reports: <agent> → <report path>
Accepted: <finding> — <user's reason>
```

A snapshot is `./scripts/tree-snapshot.sh` (tree hash of the working tree,
untracked included); `git diff <before> <after>` is exactly what a fix round
changed.

## 0. Start

1. Read the spec and the plan. Stop and tell the user if the spec is not
   `Status: approved` or the plan has no `Mode:`.
2. If the plan has no `Approved:` line, ask the user whether it is approved,
   naming the plan path and whether `critic` (plan) ran on it. On yes, add
   `Approved: <date>` as the plan's second line.
3. `git status` must be clean. `BASE` = `git rev-parse HEAD`. Write the
   state file.
4. Ask: continue here, or `/implement resume <spec-slug>` in a new chat
   (recommend the new chat when this session already holds the spec and
   planning work).

## 1. Code

- **multi:** follow the plan's "Agent routing". One `implementer` per group
  of dependent steps; parallel ones only for groups whose files do not
  overlap, launched in one message. Hand each the full plan text, the spec
  path and its steps.
- **single:** run the steps yourself under the implementer's rules: after
  each step `./scripts/verify.sh <pkg> --files <the step's tests>`, never a
  bare `cd server && pnpm test`.
- Save each Implementation Report (yours in single mode) to
  `.agent-reports/<spec-slug>/implementation-report.md`, appending one per
  implementer, and mark its steps in `Steps`. doc-writer and plan-verifier
  read that file; `resume` skips the steps already `done`.
- `Plan deviation` or `blocked`: stop and show it to the user. The fix goes
  to implementation-planner (how) or spec-creator (what), by hand.
- Then `./scripts/verify.sh <packages>`.

## 2. Architecture loop (at most 2 fix rounds)

Runs before the bug hunt: its fixes move code between layers, so a bug
review before them would review code that no longer exists.

1. Snapshot `before`. `architecture-reviewer`: scope `--uncommitted`, the
   plan path, the spec slug. `PASS` → section 3.
2. Sort each finding:
   - **local** (a wrong import, a call through a boundary): one or two
     lines → fix it yourself; more → an implementer with the findings and
     the plan.
   - **design** (a step placed in the wrong layer, a contract that must
     change): `implementation-planner` with the plan path and the findings,
     asked to amend only the affected steps; show the amended steps to the
     user; after their yes an implementer runs them.
   - **Nit**: one list to the user, fix now or accept.
3. `./scripts/verify.sh --rules` and `./scripts/verify.sh <pkg> --files
   <touched tests>`. Snapshot `after`. `architecture-reviewer` in re-review
   mode: the previous report path, the round number and `git diff <before> <after>`.
4. Still `FINDINGS` after round 2: ask the user — accept with a reason
   (goes to `Accepted`), replan by hand, or stop.

## 3. Bug hunt (at most 2 fix rounds)

1. Snapshot `before`. In one message: `critic` (mode `diff`, scope
   `--uncommitted`) and, when the diff touches input, data access, secrets,
   prompts or external calls, `security-reviewer`. `critic` (security) only
   under the root `AGENTS.md` rule. When that rule applies, first ask the
   user: `critic` (security), which Codex has declined before, or a
   `codex-security` scan of the working tree, which is slower and can stop on
   the ChatGPT usage limit. A scan that stops early has not passed: treat it
   as step 5.
2. A security-reviewer finding also starts `critic` (security) under that
   rule. Open each finding at its `file:line`: critic's Confirmed rows and
   security-reviewer's HIGH/MEDIUM findings you can reproduce in the code
   are fixed (one or two lines yourself, else an implementer); one you
   reject goes to the user with your evidence. Then
   `./scripts/verify.sh <packages>`.
3. Snapshot `after`. Re-run `critic` in mode `fix-diff` with both trees, the
   round number and its previous report; re-run `security-reviewer` on
   `git diff <before> <after>` only if it had a finding.
4. Still a Confirmed or HIGH/MEDIUM finding after round 2: ask the user, as
   in the architecture loop.
5. `critic` (security) says Codex declined the review: the gate has NOT
   passed, whatever else its report says. Do not send the same prompt again.
   Tell the user and offer a `codex-security` scan of the working tree, or
   accepting the gap with a reason. Record which one it was in `Reports` or
   `Accepted`.

## 4. Finish

1. `./scripts/verify.sh <packages>` (cached for plan-verifier).
2. `doc-writer` with the plan, the Implementation Report and the feature
   name.
3. Show the diff stat and the message; commit after the user's yes.
4. `plan-verifier` with the spec path, the plan path, the Implementation
   Report and `BASE`.
   - `COMPLETE` → set the spec to `Status: implemented`; commit after yes.
   - `GAPS` → an implementer with the gap rows (code and missing tests), a
     new commit after yes, plan-verifier again on the same `BASE`. Still
     gaps after round 2: ask the user.
5. Report: commits, verdict and `Accepted` findings with reasons.
6. Follow `.claude/skills/workflow-retro/SKILL.md` for this slug: tokens,
   agents in order, what went wrong or right, proposals for the user.

## Hand-off cheat sheet

| Agent | Give it |
|---|---|
| implementer | full plan text, spec path, its steps (or findings / gap rows) |
| architecture-reviewer | scope `--uncommitted`, plan path, slug; re-review: previous report path, round number, `git diff <before> <after>` |
| implementation-planner | plan path, the design findings, "amend only these steps" |
| critic | mode `diff`, scope `--uncommitted`, slug; re-run: mode `fix-diff`, both trees, round number, previous report path |
| security-reviewer | scope `--uncommitted` (re-run: `git diff <before> <after>`), slug |
| doc-writer | plan, `implementation-report.md` path, feature name |
| plan-verifier | spec path, plan path, `implementation-report.md` path, `BASE` |
