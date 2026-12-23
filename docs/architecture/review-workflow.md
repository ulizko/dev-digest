# Review workflow: from PR import to findings in the UI

> 🇺🇦 Ukrainian version: [review-workflow.uk.md](./review-workflow.uk.md)

End-to-end path of a pull request through DevDigest: adding the repo, syncing PRs,
running agents, the review engine, persistence, live streaming and the findings UI.

## Overview

### 1. Import: repo and PRs

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant C as Client
  participant S as Server
  participant DB as Postgres
  participant J as JobRunner
  participant GH as GitHub

  U->>C: Add repo URL
  C->>S: POST /repos
  S->>DB: insert repos
  S->>J: enqueue clone
  J->>GH: git clone --depth 1
  Note over J: then enqueue index (repo-intel)

  C->>S: GET /repos/:id/pulls
  S->>GH: pulls.list (state=all)
  S->>DB: upsert pull_requests
  S-->>C: PrMeta[] (status, score)

  C->>S: GET /pulls/:id
  S->>GH: getPullRequest (files, commits)
  S->>DB: replace pr_files + pr_commits, set head_sha
  S-->>C: PrDetail
```

### 2. Review run: from button to findings

```mermaid
sequenceDiagram
  autonumber
  actor U as User
  participant C as Client
  participant S as Server
  participant DB as Postgres
  participant B as RunBus (SSE)
  participant E as reviewer-core
  participant L as LLM

  U->>C: Run review
  C->>S: POST /pulls/:id/review
  S->>DB: insert agent_runs (running)
  S-->>C: run ids (returns immediately)
  C->>S: GET /runs/:id/events
  S->>B: subscribe (replay buffer, then live)

  Note over S,L: background, fire-and-forget
  Note over S: loadDiff: git diff, fallback to pr_files patches
  loop each target agent
    S->>E: reviewPullRequest(diff, prompt, llm)
    S-)B: progress events from onEvent
    B--)C: SSE events (Live Log)
    E->>L: completeStructured (Review schema)
    L-->>E: JSON, reprompt if invalid (up to 2x)
    Note over E: reduce, grounding, score
    E-->>S: grounded Review
    S->>DB: insert reviews + findings
    S->>DB: mark reviewed, complete run, save trace
    S->>B: complete(runId)
  end

  B--)C: stream closes
  C->>S: GET /pulls/:id/reviews
  S-->>C: ReviewDto[] with findings
  C->>U: FindingsPanel
  U->>C: accept or dismiss
  C->>S: POST /findings/:id/accept or dismiss
```

## Review engine (reviewer-core)

```mermaid
flowchart TD
  A["Diff + agent prompt + repo-intel context"] --> B["Chunking by strategy<br/>single-pass, default: whole diff in 1 call<br/>map-reduce: 1 call per file"]
  B --> P["assemblePrompt"]
  P --> L["llm.completeStructured<br/>Zod validate, reprompt up to 2x"]
  L --> R["reduceReviews"]
  R --> G{"grounding<br/>passed?"}
  G -->|no| X["dropped, reason logged"]
  G -->|yes| K["kept findings"]
  K --> S["score from severities"]
```

## Run lifecycle (`agent_runs.status`)

```mermaid
flowchart LR
  T(["POST /pulls/:id/review"]) --> R["running"]
  R --> D["done<br/>review persisted"]
  R --> F["failed<br/>diff / provider / LLM error<br/>or reapStaleRuns on boot"]
  R --> X["cancelled<br/>POST /runs/:id/cancel"]
```

---

## 1. Repo import

**`POST /repos`** → `server/src/modules/repos/service.ts` (`add`)

- `parseRepoUrl` extracts `owner/name`. An existing repo in the workspace is returned as-is (200).
- A `repos` row is inserted and a `clone` job is enqueued on `JobRunner`
  (`server/src/platform/jobs.ts`: p-queue, concurrency 3, 120s timeout, 2 retries;
  state mirrored in the `jobs` table).
- `runCloneJob` does a shallow clone (`CLONE_DEPTH = 1`). The URL is rebuilt from the
  validated `owner/name`, never taken from the payload. The token is never put in the URL.
- After the clone, an `index` job (repo-intel: repo map, file ranks, callers) is enqueued.
  It enriches the review prompt later.

## 2. PR import (list)

**`GET /repos/:id/pulls`** → `server/src/modules/pulls/routes.ts`

- With a GitHub token: `gh.listPullRequests` (Octokit, `state: 'all'`), then upsert into
  `pull_requests` on `(repo_id, number)`. On conflict it updates `title`, `headSha`,
  `status`, `updatedAt`.
- Without a token or offline it serves the persisted PRs. The read never fails (local-first).
- The list payload has no diff stats, so up to 10 PRs per request are backfilled from the detail endpoint.
- The list status comes from `deriveReviewStatus` (`server/src/modules/pulls/status.ts`):
  `needs_review` when `last_reviewed_sha ≠ head_sha`, `stale` after 7 days, otherwise `reviewed`.
- The score shown per PR is the score of its latest `review`.
- Manual sync: `POST /repos/:id/poll` (`server/src/modules/polling/routes.ts`). It does **not** trigger a review.

## 3. PR detail

**`GET /pulls/:id`** → `server/src/modules/pulls/routes.ts`

- `gh.getPullRequest` fully replaces `pr_files` (including each file's `patch`) and
  `pr_commits`, and updates `body`, the diff stats, `head_sha` and `files_head_sha`,
  all in one transaction. The [PR Brief](pr-brief.md) relies on this.
- Without GitHub it serves the persisted detail. If the head keeps moving while the
  files are read, it stores only the new `head_sha` and serves the stored files.
- `pr_files.patch` is the fallback diff source for the review.

## 4. Triggering a review

Client: `RunReviewDropdown` → `useRunReview` (`client/src/lib/hooks/reviews.ts`) →
**`POST /pulls/:id/review`** with `{agentId}` or `{all: true}`. Rate limit: 10/min.

`ReviewService.runReview` (`server/src/modules/reviews/service.ts`):

1. `resolveTargets` returns one agent or all enabled agents.
2. An `agent_runs` row (status `running`) is created **up front** for each agent, so the
   client gets a `runId` before any work starts.
3. `executor.executeRuns(...)` is launched with `void` (not awaited). The HTTP response
   with `runs` returns immediately.

## 5. Background execution

`ReviewRunExecutor` (`server/src/modules/reviews/run-executor.ts`)

**Shared pre-work (once for all agents):**

- `loadDiff` (`server/src/modules/reviews/diff-loader.ts`) first tries
  `git diff base...headSha` in the clone. If that throws or yields an empty diff, it
  rebuilds a unified diff from `pr_files.patch`.
- If the diff cannot be loaded, `failAll` marks every run `failed`, saves the trace and completes the bus.
- **PR intent** (`IntentService.resolveForReview`, `server/src/modules/intent/service.ts`) runs
  after the diff loads and before the agent loop, so a failed diff costs no classifier call and
  its log lines reach every run's trace. It never fails the run: any error is logged as
  `intent: skipped — …` and the agents run without an intent.
  - Evidence: title, body, up to 3 same-repo issues (`#n`), up to 3 same-repo `.md` docs (linked
    in the body, or `specs/` / `docs/` files changed in the PR, read from GitHub at the PR head,
    clone as fallback), commit subjects, branch, changed paths. Other-host URLs are recorded, never fetched.
  - The classifier uses the `review_intent` feature model (default `openrouter/deepseek/deepseek-v4-flash`),
    20 s timeout, one retry. Confidence is derived from the evidence, not from the model:
    `high` with a used spec or issue, `medium` with a real description, else `low`;
    category `unknown` or a suspected injection forces `low`.
  - Cache: the result is saved in `pr_intent` with a hash of the exact classifier input and model.
    A review with an equal hash reuses it (`intent: cached`); `POST /pulls/:id/intent` always recomputes and logs to pino only (no run buffer).
  - Fallback: classifier unavailable or invalid output → rule-based intent (Conventional Commits
    prefix, else `unknown`), `confidence = low`, `model = null`, saved with `input_hash = null`
    so the next review retries the classifier.

```mermaid
sequenceDiagram
  participant R as run-executor
  participant I as IntentService
  participant GH as GitHub
  participant DB as Postgres
  participant L as LLM (review_intent)

  R->>I: resolveForReview(pull, repo, runLog)
  I->>GH: getIssue, getFileContent at head SHA
  Note over I: no token or error: clone file, or note only
  I->>DB: read pr_intent
  alt input hash equals saved input_hash
    I-->>R: saved intent
  else
    I->>L: completeStructured (20 s timeout, 1 retry)
    alt classified
      L-->>I: category, summary, scope
      Note over I: sanitize, derive confidence
    else error or invalid
      Note over I: rule-based fallback, input_hash null
    end
    I->>DB: upsert pr_intent
    I-->>R: PrIntent
  end
```

**Per agent, sequentially (`runOneAgent`):**

1. `container.llm(provider)` returns the OpenAI or Anthropic adapter. A missing key fails the run.
2. If `agent.repoIntel !== false`, best-effort context is built: callers of changed
   symbols, repo skeleton, rank note ("N files are in the top 5% most-depended-on").
   Failures here only go to the log.
3. `taskLine(pull)` builds the task instruction. Key rule: never withhold a security/correctness finding.
4. The agent's effective documents for this repo (its own, then those inherited from its
   enabled skills, each path once; rules in
   [the server README](../../server/README.md#api-map-starter)) are read from the clone, once,
   before the first LLM call (`ProjectContextService.documentsForRun`). Unusable ones are
   skipped, each with a `warning: skipped attached document <path> — <reason>` line in the run
   log, ending in `, from skill <name>` for an inherited one; if the check itself throws, all are skipped as not found. The run goes on either way. Then the
   engine **`reviewPullRequest`** runs (section 6).
5. Persistence: `insertReview` (verdict, summary, score, model) → `insertFindings` →
   `markReviewed(pull.id, headSha)` → `completeAgentRun` (`done`, tokens, duration,
   grounding, `blockers = countBlockers(findings, agent.ciFailOn)`) → `saveRunTrace`
   (one JSON document: full prompt, raw output, log; `documents` with path and token estimate,
   the same paths as `specs_read`, and `skipped_documents` with path, reason and, for an inherited one, the skill name; a failed or
   cancelled run's trace names no documents outside its log) → `runBus.complete(runId)`.
6. A failure or cancel of one agent persists `failed` / `cancelled` with the error text
   and the trace. The other agents keep running.

## 6. Engine: `@devdigest/reviewer-core`

`reviewer-core/src/review/run.ts`. Pure logic, no DB or GitHub; the CI runner uses the same code.

1. **Mode.** Default is `single-pass`: the whole diff in one LLM call
   (`server/src/modules/reviews/constants.ts`). `map-reduce` makes one call per file
   when configured on the agent.
2. **`assemblePrompt`** (`reviewer-core/src/prompt.ts`):
   - system = agent prompt + `INJECTION_GUARD`, plus a project-documents rule when there are
     `specs` (`reviewer-core/README.md`, "Pipeline");
   - user = task, `## PR intent`, PR description (capped at 4000 chars), skills, memory,
     repo skeleton, specs, callers, diff.
   - `## PR intent` is optional (`ReviewInput.intent`): category, summary, scope and the used
     evidence as JSON in `<untrusted source="pr-intent">`, then a trusted usage note (unrelated
     scope at most SUGGESTION; never lowers a security or correctness finding; an extra
     low-confidence note when confidence is `low`). Without an intent the section is absent.
     The rendered section is saved as `trace.prompt_assembly.intent`.

   - `specs` are the agent's own and inherited documents (`{path, text}`), one block each under
     `## Project context`, the path on a `path:` line inside the block. Every map-reduce call
     gets the same set. The section is saved as `trace.prompt_assembly.specs`.

   All external content is wrapped in `<untrusted source="…">`; attempts to close that tag or
   open a forged one are escaped.
   Each assembled prompt is logged as one `prompt <i>/<n>: …` event: per-section source, size
   and approximate tokens, the model and the run id, never section text (M8,
   `reviewer-core/README.md` "Prompt-assembly log"; `PROMPT_LOG_VERBOSE` adds per-item
   labels locally).
3. **`llm.completeStructured<Review>`** with the Zod `Review` schema
   (`server/src/vendor/shared/contracts/findings.ts`):
   - OpenAI: `response_format: json_schema, strict`;
   - Anthropic: forced tool-use with `input_schema`.

   The output goes through `parseWithRepair`. Invalid JSON or schema mismatch triggers a
   reprompt listing the issues (up to 2 times).
4. **`reduceReviews`** (map-reduce): concatenates findings, takes the worst verdict.
5. **Citation grounding** (`reviewer-core/src/grounding.ts`): a finding is kept only if its
   `file` is in the diff and `[start_line, end_line]` intersects a new-side hunk line.
   The rest are dropped with a logged reason. Exception: kinds `secret_leak`,
   `lethal_trifecta`, `phantom`, `hook` only need the file to be in the diff.
6. **Score** is not the model's number. It is computed from the grounded findings:
   `100 − 35·CRITICAL − 12·WARNING − 3·SUGGESTION` (`reviewer-core/src/review/reduce.ts`).

Progress is emitted via `onEvent` → `RunLogger` → `RunBus`.

## 7. Live stream and UI

**SSE:** `GET /runs/:id/events` (`server/src/modules/reviews/routes.ts`). `RunBus`
(`server/src/platform/sse.ts`) keeps an in-memory buffer and an EventEmitter. A new
subscriber first gets the whole buffer, then live events. The stream ends on `done`.

**Client** (`client/src/app/repos/[repoId]/pulls/[number]/page.tsx`):

- `usePrActiveRuns` polls `/pulls/:id/runs/active` every 4s while anything is running.
  The state is server-sourced, so it survives a reload.
- `RunStatus` → `useRunEvents` opens an `EventSource` per `runId` and renders the Live Log.
  `error` events show a toast.
- When the stream closes, `onRunDone` invalidates `pr-active-runs` and `pr-runs` and calls
  `refetchReviews()` → `GET /pulls/:id/reviews`. Response: reviews newest-first, each with
  its findings (`reviewToDto`).
- `FindingsTab` → `ReviewRunAccordion` (one per run) → **`FindingsPanel`**: sorted
  CRITICAL → WARNING → SUGGESTION, "hide low confidence" toggle (threshold `< 0.65`),
  `j/k` navigation, `a`/`d` shortcuts.
- `FindingCard` → `POST /findings/:id/accept|dismiss` sets `accepted_at` or `dismissed_at`
  (mutually exclusive) → `reviews` query invalidated.
- `RunTraceDrawer` (`?trace=<runId>`) → `GET /runs/:id/trace`: full prompt, raw output, log,
  and under Configuration the documents read ("Specs read") and skipped.

---

## Known caveats

1. **`git diff` almost always fails and the fallback kicks in.** The clone is `depth=1`,
   and `fetchPullHead` (`server/src/adapters/git/simple-git.ts`) exists but is never called
   in production code. So the `headSha` commit and the merge-base for `base...head` are
   usually missing from the clone, and the diff is actually rebuilt from GitHub's
   `pr_files.patch`. GitHub truncates patches for large files and omits them for binary
   files, so those files are missing from the diff, and grounding drops findings on them
   ("file not present in diff").
2. **`pr_files` is only populated when the detail page is opened** (`GET /pulls/:id`).
   A review triggered right after a list sync, bypassing the UI, has nothing to rebuild the fallback diff from.
3. **`RunBus` state lives in memory only.** After a server restart `reapStaleRuns` cleans up
   hanging runs, but live events are gone. Completed run history is available from `run_traces`.
