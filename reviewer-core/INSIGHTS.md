# reviewer-core/ insights

Append-only — written via the engineering-insights skill.

## What Works

- 2026-12-20 — Guard "no prompt text in logs" with canaries: plant a unique string in every `PromptParts` input and assert none appears in `JSON.stringify` of the events, in summary and verbose mode, single-pass and map-reduce; mutation-checked — putting a memory entry into its label fails the test (`test/prompt-log.test.ts:142`)

## What Doesn't Work

- 2026-12-20 — Don't call `sliceDiff` once per file to walk every file: it re-splits the whole raw diff each call, so cost is files × diff size (Codex flagged it in verbose prompt logging). Split the raw diff once on `^diff --git` instead (`src/review/reduce.ts:59`, `src/review/run.ts:144`)

## Codebase Patterns

## Tool & Library Notes

## Recurring Errors & Fixes

## Session Notes

### 2026-12-20
- M8: `assemblePrompt` returns per-section stats and `reviewPullRequest` emits one `prompt_assembly` event per LLM call, sizes and labels only (`src/prompt.ts:168`, `src/review/run.ts:205`).

## Open Questions

- 2026-12-03 — `verdict` is passed through from the model: deepseek-v4-flash returned `request_changes` with only WARNING findings, and in another run let the PR description ("test is intentionally minimal") soften the review despite the injection guard. Derive the verdict from finding severities (as `score` already is)? Separate ticket (`src/review/run.ts:208`, `../docs/experiments/m3-5-test-quality-skills.md`)
