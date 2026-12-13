# reviewer-core/ insights

Append-only — written via the engineering-insights skill.

## What Works

## What Doesn't Work

## Codebase Patterns

## Tool & Library Notes

## Recurring Errors & Fixes

## Session Notes

## Open Questions

- 2026-12-03 — `verdict` is passed through from the model: deepseek-v4-flash returned `request_changes` with only WARNING findings, and in another run let the PR description ("test is intentionally minimal") soften the review despite the injection guard. Derive the verdict from finding severities (as `score` already is)? Separate ticket (`src/review/run.ts:208`, `../docs/experiments/m3-5-test-quality-skills.md`)
