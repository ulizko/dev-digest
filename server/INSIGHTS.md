# server/ insights

Append-only — written via the engineering-insights skill.

## What Works

- 2026-12-20 — To assert what a review run sends to pino in an `*.it.test.ts`, call `new ReviewService(app.container).runReview(workspaceId, prId, [agentRow], captureLog)` instead of `POST /pulls/:id/review`: the route logs through `req.log`, which a test cannot intercept (`test/reviews.it.test.ts:281`)

- 2026-12-22 — To check a prompt rule with a real model when no PR breaks it, make a throwaway repo in the dev DB: a git clone under `server/clones/<owner>/<name>` with `main` and a feature branch, rows in `repos`, `pull_requests` (real `head_sha`) and `pr_files`, then `POST /pulls/:id/review`; `loadDiff` takes the local `git diff`, so nothing goes to GitHub. Check that the diff is not empty before paying for a run. `DELETE /repos/:id` leaves the `agent_runs` rows with `pr_id` null: delete them by id (`src/modules/reviews/diff-loader.ts:12`)

## What Doesn't Work

- 2026-11-20 — Don't run `npx prettier --write` on server files: there is no prettier config, so it rewrites every quote to double and reindents the file; edit by hand in the existing single-quote style (`src/db/schema/runs.ts`)

- 2026-12-07 — `POST /pulls/:id/review` on a PR that only came in through `GET /repos/:id/pulls` reviews an EMPTY diff (score 100, "the diff is empty"): `pr_files` are written only when the PR detail is first loaded. Call `GET /pulls/:id` (or open the PR page) before the first review of a fresh PR, and delete the bogus run (`src/modules/pulls/routes.ts:216`)

- 2026-12-20 — Don't pick test PRs by `body` from `GET /repos/:id/pulls`: the list carries no body, so every PR looks "empty" there (an M7 live check took templated and filled PRs for empty ones). Read `body` from `GET /pulls/:id` (`src/modules/pulls/routes.ts:26`)

- 2026-12-20 — Supersedes 2026-12-20 "the list carries no body": GitHub's `pulls.list` does return `body`; our `listPullRequests` dropped it, so a PR reviewed without opening its detail page gave the intent classifier an empty description. Both list syncs now store it — keep `pulls/routes.ts` and `polling/routes.ts` in step when the PR row gains a field (`src/modules/pulls/routes.ts:54`, `src/modules/polling/routes.ts:38`)

## Codebase Patterns

- 2026-11-20 — A run's persisted log is snapshotted when the trace object is built (`log: runLog.logFor(runId)`); anything logged after that, incl. `Run complete; trace persisted`, only reaches live SSE, not the trace — emit lines meant for the log tab before building the trace (`src/modules/reviews/run-executor.ts:287`)

- 2026-11-22 — "Run all enabled agents" writes one `reviews` row per agent as each finishes, so "the PR's latest review" is just the last agent to finish and hides the others' findings (PR #2296 showed 0 FINDINGS / SCORE 100 while another agent had a CRITICAL / 62); aggregate PR-level numbers over the latest review per `(pr_id, agent_id)` instead (`src/modules/pulls/routes.ts:129`)

- 2026-12-02 — `agent_skills` has no `workspace_id`, and `AgentsService.setSkills/linkSkill` validate only the agent, so a link to another workspace's skill can exist; count links by joining the other side with the same `workspace_id`, and validate the skill's workspace when touching linking (`src/modules/skills/repository.ts:38`, `src/modules/agents/service.ts:149`)

- 2026-12-03 — A full-set replace (delete all rows + insert) is not safe in a bare transaction: two concurrent saves both delete, then both insert and collide on the PK; lock the parent row first (`SELECT … FOR UPDATE` on `agents`) so the saves serialize (`src/modules/agents/repository.ts:235`)

- 2026-12-03 — When a link table gains a flag (`agent_skills.enabled`), every count derived from those links must apply it too; the agent card kept showing "4 skills" with `0 of 4 enabled` until `skill_count` filtered on the link and skill `enabled` (`src/modules/agents/repository.ts:59`)

- 2026-12-04 — Conventions are listed by `accepted DESC, confidence DESC` with no tiebreaker, and most candidates score 1.0, so after an edit or accept the refetch can reorder equal-confidence cards; locate a card by its rule text, never by position, in tests and scripted demos (`src/modules/conventions/repository.ts:16`)

- 2026-12-16 — `POST /pulls/:id/review {agentId}` runs a disabled agent: only the `all: true` branch of `resolveTargets` filters on `enabled`. Callers by id (the MCP server) must check `enabled` themselves until the server does (`src/modules/reviews/service.ts:50`)

- 2026-12-17 — Save the run trace before marking `agent_runs` terminal: anything that polls the status (`waitForPrRuns`, the MCP server, CLI) reads `/runs/:id/trace` as soon as it sees `done`, and got a 404 while the trace was still being written. Keep this order in both the success and the failure path; the regression test slows `saveRunTrace` by 300 ms to make the race deterministic (`src/modules/reviews/run-executor.ts:284`, `test/reviews.it.test.ts:290`)

- 2026-12-17 — The repo-intel index can lag the repo by many commits: on 2026-12-17 `ulizko/dev-digest` was indexed at `92268dc` while `main` was `a439e18`, so whole modules (skills, conventions) were missing from blast callers. Blast lines come from the index, not the PR head — link them with the index `lastIndexedSha`, and `POST /repos/:id/resync` before a live check or demo (`src/modules/blast/service.ts:23`)


- 2026-12-20 — `RunLogger.event` sends `data` to SSE and pino only; the persisted trace log keeps `{t, kind, msg}`. Put what the Log tab must keep in `msg`, keep prompt or PR text out of `msg` and `data` alike, and test a no-leak rule in all three sinks (`src/platform/run-logger.ts:52`, `src/platform/run-logger.ts:94`)

- 2026-12-20 — Smart Diff picks "the latest review per agent" twice — in SQL on the server and in JS on the client from `GET /pulls/:id/reviews` — and both rely on the order `createdAt desc, id desc`. `reviewsForPull` gained the `id` tie-break for this; keep every query that feeds a latest-per-agent pick on the same order, or the counters and the server's `finding_lines` disagree on equal timestamps (`src/modules/reviews/repository/review.repo.ts:66`, `src/modules/smart-diff/repository.ts:40`)

- 2026-12-22 — Do every fallible read a save's response needs before the write: the agent attachments `PUT` re-read the clone after its commit, so a failing `git ls-files` answered 500 for a stored save. Accepted cost: a failing read now blocks the save, even one that clears the set (`src/modules/project-context/service.ts:128`)

## Tool & Library Notes

- 2026-12-03 — Don't use `fflate.unzipSync` on untrusted zips: it allocates the entry's declared size, keeps inflating past it (excess silently dropped) and never checks CRC, so a forged small-size bomb burns CPU and passes a size check. Read the central directory yourself and inflate one entry with `zlib.inflateRawSync(data, { maxOutputLength })` (throws `RangeError` at the cap) plus `zlib.crc32` (`src/modules/skills/zip.ts:99`)

- 2026-12-03 — `\p{Cc}` does not cover U+2028/U+2029 (they are `Zl`/`Zp`); a "single line" check for text that lands in a prompt needs `[^\p{Cc}\p{Zl}\p{Zp}]` (`src/modules/skills/routes.ts:15`)

- 2026-12-03 — `vi.spyOn` on an ESM module export does not reliably intercept calls from other modules; prove "X is never called" through an observable side effect instead (e.g. give the skipped zip entry a broken CRC so extracting it would throw) (`test/skills-import.test.ts:49`)

- 2026-12-02 — Route-schema (zod) validation failures return 422, not 400 — the app's error handler maps them (`src/app.ts:133`); assert 422 in it-tests

- 2026-11-20 — Drizzle `sum()` returns `string | null` (Postgres numeric), not a number — convert with `Number()` before putting it in a `z.number()` contract, and assert `typeof === 'number'` in the it-test (`src/modules/pulls/routes.ts:140`)

- 2026-11-20 — Run cost for OpenRouter comes from the API's `usage.cost` (verified equal to the OpenRouter Activity dashboard); `PriceBook` → static `pricing.ts` is only a fallback when a response lacks `usage.cost`, and the PriceBook cache is not warmed on boot, so the stale static table (`deepseek-v4-flash` $0.14/$0.28 vs live $0.09/$0.18 per 1M) can leak into a cost on the first such call — refresh the table if fallback numbers look off (`src/adapters/llm/pricing.ts:31`, `reviewer-core/src/llm/openrouter.ts:107`)

- 2026-12-17 — The app sets the zod `serializerCompiler`, so a route `response: { 200: Schema }` is enforced: the body is `safeParse`d and a mismatch throws `ResponseSerializationError` (500). No route used response schemas before blast; add one when "the response passes the contract" must hold (`src/app.ts:66`, `src/modules/blast/routes.ts:14`)


- 2026-12-17 — On a fork, GitHub's `GET /commits/{sha}/pulls` also returns the parent repo's PRs, whose numbers clash with the fork's; key PRs by `base.repo.full_name` + number and link through that repo, never by number alone (`src/adapters/github/octokit.ts:396`)

- 2026-12-20 — `deepseek/deepseek-v4-flash` is a reasoning model and `max_tokens` covers its hidden `reasoning_tokens`: at 600 the intent classifier hit `finish_reason: length` with `content: null` on ~1 in 3 PRs, which surfaces only as "failed schema validation". Reasoning reached 1304 tokens on a tiny PR; budget ≥4000 for structured calls on this model, and check `completion_tokens_details.reasoning_tokens` when a cheap model "returns invalid JSON" (`src/modules/intent/constants.ts:3`)

- 2026-12-20 — Octokit `repos.getContent` with `mediaType: { format: 'raw' }` downloads the whole file (up to 100 MB) before any cap applies; the default JSON format inlines base64 `content` only for files ≤ 1 MB and returns it empty above that, so use JSON when reading untrusted paths and cap afterwards (`src/adapters/github/octokit.ts:381`)

- 2026-12-22 — `DrizzleQueryError.message` holds the SQL and all parameters, so logging `err.message` of a failed insert prints the row; for `run_traces` that was the whole prompt, in pino, SSE and `agent_runs.error`. Rethrow `err.cause` from a query that carries prompt or repo text (`src/modules/reviews/repository/run.repo.ts:187`)

- 2026-12-23 — Under `vi.useFakeTimers` postgres.js cannot open a new connection and the OpenRouter SDK request stalls, so a time-limit test hangs. Fake only `setTimeout`, `clearTimeout` and `Date`, open the pool connections before faking, stub the LLM, and wait with `setImmediate` (`test/brief.it.test.ts:388`)

- 2026-12-23 — js-tiktoken can block the process: `encode` is quadratic on one long unbroken run, and a binary search over a cut that can never fit repeats the full count about 14 times (10,000 symbols took 7 s, 1.8 s after trying the largest cut first). A literal special token also throws unless you call `encode(text, [], [])` (`src/adapters/tokenizer/index.ts:23`, `src/modules/brief/prompt.ts:101`)
- 2026-12-23 — A cap on one long run does not cap the total: js-tiktoken on a 65,536-char PR description of 200-letter runs, just under the old limit of 201, blocked the process for 8–19 s through `fitFacts`; at 50 the worst measured case is 5 s. Benchmark text made of many runs right at the limit, not only one huge run (`src/adapters/tokenizer/index.ts:23`).

- 2026-12-27 — Don't join a grouped subquery to its parent rows for a total: with no planner statistics Postgres estimated one row and rescanned the whole group for each run (1,000 runs × 10,000 findings: p95 210 ms alone, 977 ms under the parallel suite). Two one-row aggregates joined with `crossJoin` take 9 ms and cannot multiply a run's cost either (`src/modules/agents/repository.ts:203`)

## Recurring Errors & Fixes

- 2026-12-22 — Every repo route answers 500 (failed query selecting the new column) right after a Drizzle schema edit → a running `pnpm dev` (`tsx watch`) reloads the new schema before the dev database has it; run `pnpm db:migrate` as soon as the migration is generated (`src/db/schema/repos.ts:19`)

- 2026-11-20 — `*.it.test.ts` fail with "Could not find a working container runtime strategy" on colima (no `/var/run/docker.sock`) → run with `DOCKER_HOST=unix://$HOME/.colima/default/docker.sock TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock` (`test/helpers/pg.ts:36`)

- 2026-12-22 — A run ends `failed` with "unsupported Unicode escape sequence" after its review is already saved → `jsonb` rejects `\u0000` (and a lone surrogate) in the trace; clean the text where it is read, not at the insert, so prompt, trace and preview stay equal (`src/platform/contained-read.ts:43`)

- 2026-12-23 — The PR Brief answers "The model provider is unavailable" within a second → check for an expired key (401) before suspecting an outage: `brief_no_api_key` covers only a missing key, and `GET /settings/secrets-status` says `true` for an expired one. Renew the key or pick another Risk Brief model (`src/modules/brief/constants.ts:22`)

## Session Notes

### 2026-11-20
- M1 Run Cost Badge shipped (`specs/M1-run-cost.md`): per-run `agent_runs.cost_usd`, per-PR SUM in the PR list; verified against the OpenRouter dashboard on one real run (`src/db/schema/runs.ts:22`).

### 2026-11-22
- M2 severity counters shipped (`specs/M2-severity-counters.md`): PR list `severity_counts`/`review_ids`, SCORE = min over each agent's latest review, index on `findings(review_id)` (`src/modules/pulls/routes.ts:192`, `src/db/schema/reviews.ts:47`).

### 2026-12-02
- M3.1 skills CRUD (`specs/M3-skills-storage.md`): `GET /skills` with `agent_count`, `GET /agents` with `skill_count`, body-only versioning under `SELECT … FOR UPDATE` (`src/modules/skills/repository.ts:66`).

### 2026-12-03
- M3.3 agent skills (`specs/M3-agent-skills.md`): `agent_skills.enabled`, workspace-checked full-set `POST /agents/:id/skills`, enabled skills passed to the prompt as `### <name>` blocks (`src/modules/reviews/run-executor.ts:187`).
- M3.4 skill import (`specs/M3-skill-import.md`): `.md`/`.zip` preview without writes, own zip reader on `zlib`, imports saved disabled as `imported_file`, shared name/description/body limits (`src/modules/skills/import.ts:56`).
- M3.5 Test Quality Reviewer + 4 skills (3 created, 1 imported) and the skills-on/off control experiment on ulizko/dev-digest#2 (`../docs/experiments/m3-5-test-quality-skills.md`); `skill_count` now counts only skills that reach the prompt (`src/modules/agents/repository.ts:59`).

### 2026-12-04
- M4 Conventions Extractor (`specs/M4-conventions.md`): configs + top-12 ranked samples → one structured call → evidence grounded against the same truncated sample text, Re-scan replaces pending under the repo row lock; live run on ulizko/dev-digest kept 8/8, skill reached the reviewer prompt (`src/modules/conventions/service.ts:88`).

### 2026-12-13
- Skill versions API: `GET /skills/:id/versions` + `POST …/versions/:version/restore`; restore reuses `update`, so the same body is a no-op and history only grows (`src/modules/skills/service.ts:56`).

### 2026-12-17
- M6 Blast radius (`specs/M6-blast-radius.md`): `GET /pulls/:id/blast` over one `getBlastRadius` call; facade fixes — per-symbol cap instead of a global one, partial index → `index_partial`, flag off → `flag_off` without parsing the clone, callers carry `declFile` (`src/modules/blast/helpers.ts:28`, `src/modules/repo-intel/service.ts:221`).


### 2026-12-20
- M8 prompt-assembly logging (`specs/M8-prompt-assembly-logging.md`): executor passes `correlationId: runId` and `promptLog`; `PROMPT_LOG_VERBOSE` fails fast at config load with `NODE_ENV=production` or a non-loopback `API_HOST` (`src/platform/config.ts:90`).

### 2026-12-20
- M9 Smart Diff (`specs/M9-smart-diff.md`): `GET /pulls/:id/smart-diff` over a pure regex `classifyFile` (first match wins, HTTP-free for L08), response enforced by the `SmartDiff` contract, no LLM or GitHub call (`src/modules/smart-diff/helpers.ts:5`)

### 2026-12-22
- Agents verify per step with `./scripts/verify.sh server --files <tests>`, never a bare `pnpm test`, because the `.it` gate below does not skip on colima (`test/helpers/pg.ts:27`)

### 2026-12-22 (SPEC-02)
- Agent documents in the prompt and trace: `agent_documents`, `documentsForRun` read once per run, skipped documents as `warning:` info lines; a live check with claude-sonnet-5.5 cited the document in 3 of 3 runs (`src/modules/project-context/service.ts:118`)

### 2026-12-22 (SPEC-03)
- Agents inherit the documents of their active skills; `effective` is the only place that merges own and inherited ones, for the tab and the run alike (`src/modules/project-context/service.ts:152`)

### 2026-12-23 (SPEC-04)
- PR Brief: one structured call over stored facts, cut to 8,000 tokens and checked in code; `GET /pulls/:id` now stores the files and their head in one transaction (`src/modules/brief/service.ts:79`, `src/modules/reviews/repository/pull.repo.ts:48`)

## Open Questions

- 2026-12-03 — `/runs/:id/events`, cancel and `/runs/:id/trace` never check the run's workspace; since M3.3 a trace carries full skill bodies. Fine for a single-user local tool — needs its own ticket before multi-tenant use (`src/modules/reviews/routes.ts:48`)
- 2026-12-04 — Re-scan dedupes new candidates against accepted ones only by exact rule text (trim + lowercase), but the model rephrases accepted rules on every scan: live, 3 accepted rules came back as 3 near-duplicate pending ones. Consider deduping by `evidence_path` + snippet, or listing accepted rules in the prompt as "already known" (`src/modules/conventions/repository.ts:62`)
- 2026-12-04 — Codex (gpt-5.6-sol) flagged a TOCTOU in `readContainedFile`: it validates with `realpath`/`stat`, then reopens the path with `readFile`, so a concurrent resync (`git reset --hard`) could swap in a symlink or a bigger file between the two. Pre-existing and shared by repo-intel, astgrep and conventions — fix in its own ticket (open once, `fstat` the descriptor, read ≤ maxBytes+1) (`src/platform/contained-read.ts:33`)
- 2026-12-04 — `reviews.it.test.ts` "puts only skills enabled for the agent…" failed once in a full parallel `.it.test` run (`trace.prompt_assembly` undefined) and passed 3/3 alone; likely a race between the run finishing and the trace read. Re-run before chasing it, and file a ticket if it recurs (`test/reviews.it.test.ts:229`)
- 2026-12-13 — The `reviews.it.test.ts` "puts only skills enabled for the agent…" flake recurred on 2026-12-12 and 2026-12-13: one failure per full 314-test parallel run, 8/8 when run alone. Two repeats now, so the ticket from the 2026-12-04 entry is due (`test/reviews.it.test.ts:229`)
- 2026-12-16 — `POST /runs/:id/cancel` likely never stops a live run: `cancelRun` calls `runBus.cancel()` and then `complete()`, which deletes the id from `cancelled`, so the executor's `isCancelled` check no longer sees it and the run can finish as `done` over the `cancelled` row. Needs its own ticket; the MCP server deliberately does not cancel on client abort until then (`src/platform/sse.ts:79`, `src/modules/reviews/service.ts:85`)
- 2026-12-17 — Supersedes 2026-12-04 and 2026-12-13 "`reviews.it.test.ts` skills test flakes in a full parallel run": root cause found and fixed — the executor marked the run `done` before saving its trace, so a test that saw `done` could read a missing trace (`trace.prompt_assembly` undefined). It also hit "leaves the skills block out…" in CI on 2026-12-17. Full `.it.test` ran 3/3 green after the fix (`src/modules/reviews/run-executor.ts:284`)
- 2026-12-20 — `withTimeout` only stops waiting: the intent classifier call (20 s) and every other LLM call keep running and billing after the timeout, because LLM ports take no `AbortSignal`. Threading a signal through reviewer-core providers is a cross-package change — own ticket (`src/platform/resilience.ts:20`, `src/modules/intent/service.ts:138`)
- 2026-12-22 — The `.it` skip gate `dockerAvailable()` runs `docker info`, which passes on colima through the docker CLI context, while testcontainers looks for `/var/run/docker.sock` and finds no runtime — so without `DOCKER_HOST` the 13 `*.it.test.ts` files FAIL instead of skipping, despite the "skip cleanly" comment. Fix the gate to use testcontainers detection (or check `DOCKER_HOST`); no ticket filed yet (`test/helpers/pg.ts:27`)
- 2026-12-22 — Supersedes 2026-12-04 "TOCTOU in `readContainedFile`": fixed — both contained reads open the file once, then check and read that descriptor. `O_NOFOLLOW` alone is not enough: it guards only the last path segment, so a folder swapped for a link still escaped until the opened inode was compared with the re-resolved path (`src/platform/contained-read.ts:68`, `test/contained-read-race.test.ts:51`)
- 2026-12-22 — The PR description is cut at 4,000 UTF-16 units, which can split an emoji and leave a lone surrogate that `jsonb` rejects, so the run would fail while saving its trace (found by review, not reproduced). Cut on a code point; own ticket (`../reviewer-core/src/prompt.ts:218`)
- 2026-12-22 — `insertReview` and `insertFindings` still throw Drizzle's message with its parameters, and the executor logs it: model text, not the prompt. Use the error's `cause` in the executor's catch; own ticket (`src/modules/reviews/repository/review.repo.ts:25`)
- 2026-12-22 — A run reads skill bodies and inherited documents with two queries, so a skill toggled between them gives one run its text without its documents, or the reverse. Accepted for SPEC-03 (the next run is correct); a fix needs one snapshot across the agents and project-context modules (`src/modules/reviews/run-executor.ts:205`)
- 2026-12-23 — Without a built index, `getBlastRadius` walks and reads the whole clone once per changed symbol, and `withTimeout` does not stop it, so retries of the PR Brief overlap; Blast radius on Overview uses the same path. Found by Codex, not measured, needs its own ticket (`src/modules/repo-intel/service.ts:291`)
- 2026-12-23 — Supersedes 2026-12-23 "Without a built index, `getBlastRadius` walks and reads the whole clone once per changed symbol": fixed — `CodeIndex.references` takes all symbols at once, so pass the full list and never call it in a loop (51 symbols on this repo: 5.5 s before, 0.5 s after, same result). Still true: `withTimeout` does not stop a running scan (`src/modules/repo-intel/service.ts:330`)
