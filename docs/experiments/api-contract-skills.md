# API Contract Reviewer: control experiment

Date: 2026-12-07. Homework 2, API Contract Reviewer.

## Question

Do the four API-contract skills change what the reviewer finds on a PR that
breaks a route and renames a response field?

## Setup

- **Agent:** API Contract Reviewer, `deepseek/deepseek-v4-flash`, single-pass,
  created in the UI. Prompt:
  [`docs/agent-prompts/api-contract-reviewer.md`](../agent-prompts/api-contract-reviewer.md)
  — role and required blocks only, no checklist (the M3.5 lesson: a checklist
  in the system prompt leaks into the no-skills control).
- **Skills** (linked in this order, all `enabled`; sources in
  [`docs/skills/api-contract/`](../skills/api-contract/)):
  | Skill | Type | How it got in |
  |---|---|---|
  | `breaking-change` | rubric | created in the UI |
  | `response-schema` | rubric | created in the UI |
  | `semver-discipline` | convention | created in the UI |
  | `deprecation-policy` | convention | imported from `deprecation-policy.md` via preview, saved disabled, enabled after reading |
- **PR under review:** [ulizko/dev-digest#4](https://github.com/ulizko/dev-digest/pull/4)
  (never merge) — `GET /providers/:id/models` becomes `GET /models?provider=<id>`
  and `ModelInfo.contextLength` is renamed to `context_window`; client updated,
  no deprecation, no version bump. The change is deliberately different from
  the skills' good/bad examples, so the skills cannot hand over the answer.
- **Variable:** skills unchecked for the agent (`0 of 4 enabled`) vs checked
  (`4 of 4 enabled`). Everything else identical.

## Result

| | Without skills | With skills |
|---|---|---|
| Live log | `skills: 0 attached` | `skills: 4 attached` |
| Trace → Prompt assembly | no Skills block | Skills block, 4 `### <name>` sub-blocks, ≈ 1 386 tokens |
| `tokens_in` | 5 607 | 7 021 (+1 414) |
| Findings | 2 CRITICAL — field rename, route move | 2 CRITICAL — route removed **without deprecation**, field renamed **without deprecation**; 1 WARNING — breaking changes **without a major version bump** |
| Verdict / score | request_changes / 30 | request_changes / 18 |
| Suggested fix | alias or redirect "during a deprecation period" | deprecated alias with `Deprecation` and `Sunset` headers, removal only in the next major; bump the major and write the migration in a changelog |
| Cost | $0.00062 | $0.00078 |

Both variants catch the two breaks — they are loud in the diff. The skills add
what the model did not ask on its own: `semver-discipline` produced the
version-bump finding, and `deprecation-policy` turned "keep it for a while"
into a concrete deprecation (marker headers, removal in a major). The +1 414
input tokens match the trace's ≈ 1 386 estimate for the Skills block.

## What we learned

1. **A fresh PR must be opened in DevDigest before the review.** The first
   no-skills run reviewed an empty diff (score 100, "the diff is empty"): the
   PR's files are fetched when its page (`GET /pulls/:id`) is first loaded, and
   `POST /pulls/:id/review` does not fetch them. The run was deleted and
   repeated after the files loaded.
2. **Obvious breaks need no skill.** The base model already knows that a
   removed route or a renamed field breaks clients. Skills pay off on the
   policy layer — versioning and deprecation — that the diff does not show.
3. **Untrusted PR text still pulls.** Both runs cite "the PR description
   confirms the editor's model picker uses this" as evidence of client impact.

## Limits

One run per variant on a 12-line diff; LLM variance between runs is real. The
comparison shows the mechanism, not a measured detection rate.
