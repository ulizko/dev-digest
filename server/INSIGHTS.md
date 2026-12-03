# server/ insights

Append-only — written via the engineering-insights skill.

## What Works

## What Doesn't Work

- 2026-11-20 — Don't run `npx prettier --write` on server files: there is no prettier config, so it rewrites every quote to double and reindents the file; edit by hand in the existing single-quote style (`src/db/schema/runs.ts`)

## Codebase Patterns

- 2026-11-20 — A run's persisted log is snapshotted when the trace object is built (`log: runLog.logFor(runId)`); anything logged after that, incl. `Run complete; trace persisted`, only reaches live SSE, not the trace — emit lines meant for the log tab before building the trace (`src/modules/reviews/run-executor.ts:287`)

- 2026-11-22 — "Run all enabled agents" writes one `reviews` row per agent as each finishes, so "the PR's latest review" is just the last agent to finish and hides the others' findings (PR #2296 showed 0 FINDINGS / SCORE 100 while another agent had a CRITICAL / 62); aggregate PR-level numbers over the latest review per `(pr_id, agent_id)` instead (`src/modules/pulls/routes.ts:129`)

- 2026-12-02 — `agent_skills` has no `workspace_id`, and `AgentsService.setSkills/linkSkill` validate only the agent, so a link to another workspace's skill can exist; count links by joining the other side with the same `workspace_id`, and validate the skill's workspace when touching linking (`src/modules/skills/repository.ts:38`, `src/modules/agents/service.ts:149`)

- 2026-12-03 — A full-set replace (delete all rows + insert) is not safe in a bare transaction: two concurrent saves both delete, then both insert and collide on the PK; lock the parent row first (`SELECT … FOR UPDATE` on `agents`) so the saves serialize (`src/modules/agents/repository.ts:235`)

## Tool & Library Notes

- 2026-12-02 — Route-schema (zod) validation failures return 422, not 400 — the app's error handler maps them (`src/app.ts:133`); assert 422 in it-tests

- 2026-11-20 — Drizzle `sum()` returns `string | null` (Postgres numeric), not a number — convert with `Number()` before putting it in a `z.number()` contract, and assert `typeof === 'number'` in the it-test (`src/modules/pulls/routes.ts:140`)

- 2026-11-20 — Run cost for OpenRouter comes from the API's `usage.cost` (verified equal to the OpenRouter Activity dashboard); `PriceBook` → static `pricing.ts` is only a fallback when a response lacks `usage.cost`, and the PriceBook cache is not warmed on boot, so the stale static table (`deepseek-v4-flash` $0.14/$0.28 vs live $0.09/$0.18 per 1M) can leak into a cost on the first such call — refresh the table if fallback numbers look off (`src/adapters/llm/pricing.ts:31`, `reviewer-core/src/llm/openrouter.ts:107`)

## Recurring Errors & Fixes

- 2026-11-20 — `*.it.test.ts` fail with "Could not find a working container runtime strategy" on colima (no `/var/run/docker.sock`) → run with `DOCKER_HOST=unix://$HOME/.colima/default/docker.sock TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock` (`test/helpers/pg.ts:36`)

## Session Notes

### 2026-11-20
- M1 Run Cost Badge shipped (`specs/M1-run-cost.md`): per-run `agent_runs.cost_usd`, per-PR SUM in the PR list; verified against the OpenRouter dashboard on one real run (`src/db/schema/runs.ts:22`).

### 2026-11-22
- M2 severity counters shipped (`specs/M2-severity-counters.md`): PR list `severity_counts`/`review_ids`, SCORE = min over each agent's latest review, index on `findings(review_id)` (`src/modules/pulls/routes.ts:192`, `src/db/schema/reviews.ts:47`).

### 2026-12-02
- M3.1 skills CRUD (`specs/M3-skills-storage.md`): `GET /skills` with `agent_count`, `GET /agents` with `skill_count`, body-only versioning under `SELECT … FOR UPDATE` (`src/modules/skills/repository.ts:66`).

### 2026-12-03
- M3.3 agent skills (`specs/M3-agent-skills.md`): `agent_skills.enabled`, workspace-checked full-set `POST /agents/:id/skills`, enabled skills passed to the prompt as `### <name>` blocks (`src/modules/reviews/run-executor.ts:187`).

## Open Questions

- 2026-12-03 — `/runs/:id/events`, cancel and `/runs/:id/trace` never check the run's workspace; since M3.3 a trace carries full skill bodies. Fine for a single-user local tool — needs its own ticket before multi-tenant use (`src/modules/reviews/routes.ts:48`)
