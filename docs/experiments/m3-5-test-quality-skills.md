# M3.5 — Test Quality Reviewer: control experiment

Date: 2026-12-03. Lab 2, step 2, part 5.

## Question

Do linked skills change what a reviewer agent finds, and is their cost visible
in the run trace?

## Setup

- **Agent:** Test Quality Reviewer, `deepseek/deepseek-v4-flash`, single-pass.
  Prompt: [`docs/agent-prompts/test-quality-reviewer.md`](../agent-prompts/test-quality-reviewer.md).
- **Skills** (linked in this order, all `enabled`):
  | Skill | Type | How it got in |
  |---|---|---|
  | `edge-cases` | rubric | created in the UI |
  | `flaky-tests` | convention | created in the UI |
  | `over-mocking` | convention | imported from `over-mocking.md` via preview, saved disabled, enabled after reading |
  | `uncovered-branches` | rubric | created in the UI |
- **PR under review:** [ulizko/dev-digest#2](https://github.com/ulizko/dev-digest/pull/2)
  — `scoreBand(score)` with a range guard (`RangeError`), three bands
  (`pass` ≥ 80, `warn` ≥ 50, `fail`) and a single happy-path test
  (`scoreBand(95) === 'pass'`).
- **Variable:** skills unchecked for the agent (`0 of 4 enabled`) vs checked
  (`4 of 4 enabled`). Everything else identical.

## Result (agent prompt v4)

| | Without skills | With skills |
|---|---|---|
| Live log | `skills: 0 attached` | `skills: 4 attached` |
| Trace → Prompt assembly | no Skills block | Skills block, 4 `### <name>` sub-blocks in link order, ≈ 742 tokens |
| `tokens_in` | 4 051 | 4 782 (+731) |
| Findings | 2 — "warn and fail bands", "error/edge cases" | 5 — `warn` branch, `fail` branch, boundary 80, boundary 50, `RangeError` path |
| Verdict | comment | request_changes |
| Cost | $0.00045 | $0.00059 |

With skills the agent names each uncovered branch (`uncovered-branches`) and each
boundary (`edge-cases`) as its own finding; without them it reports two lumped
gaps. The +731 input tokens match the trace's ≈ 742 estimate for the Skills block.

## What we learned

1. **The control must be blind.** The first run used prompt v3, whose severity
   rubric named "a branch, a boundary, an error path" and asked to check every
   behaviour. Without skills it already found 4 gaps (with skills: 3, adding the
   "one below the limit" input 49). The skills' checklist was leaking through the
   system prompt. v4 keeps the role and the required blocks only; specifics come
   from skills.
2. **Untrusted PR text still pulls on a weak model.** The no-skills v4 run wrote
   that the PR description "acknowledges the test is intentionally minimal", even
   though the injection guard says such claims never descope a review. It still
   reported the gaps, but softer.
3. **Verdict is the model's.** The with-skills run returned `request_changes`
   with only WARNING findings, against the prompt's verdict rule. The engine
   passes the verdict through (see [`agent-prompts/README.md`](../agent-prompts/README.md)).

## Limits

One run per variant on a 22-line diff; LLM variance between runs is real (v3 vs
v4 shows how much the prompt matters). The comparison shows the mechanism —
skills reach the prompt, cost tokens, and sharpen findings — not a measured
detection rate.
