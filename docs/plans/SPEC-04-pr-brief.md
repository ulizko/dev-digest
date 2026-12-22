# Implementation Plan: PR Brief — summary, risk areas and review focus on Overview
Approved: 2026-12-22
Spec: `specs/SPEC-04-pr-brief.md`
Mode: multi

This is revision 2, after the critic's report. It follows the spec text with the Changelog of 2026-12-22. The user approved that text and this plan on 2026-12-22. Everything below comes from reading the code. Nothing was run.

**Approach.** A new server module `brief` reads facts that already exist, cuts them to the budget, makes one model call, checks the answer in code and stores it in the empty `pr_brief` table. The PR page load now saves the head commit and the files together, so a brief always knows its commit. The client puts the brief, Intent and Blast radius into one card and passes a jump target to Files changed.

## AC coverage
Server test files (`server/test/`):
- **contracts** = `contracts.test.ts`
- **octokit** = `octokit-pull-detail.test.ts`
- **detail** = `pull-detail.it.test.ts`
- **verify** = `brief-helpers.test.ts`
- **budget** = `brief-budget.test.ts`
- **facts** = `brief-facts.it.test.ts`
- **api** = `brief.it.test.ts`

Client test files:
- **hook** = `client/src/lib/hooks/brief.test.tsx`
- **card** = `PrBriefCard.test.tsx`
- **diff** = `DiffTab.test.tsx`
- **page** = `[number]/page.test.tsx`

| AC | Steps | Test › case |
|---|---|---|
| AC-1, AC-3, AC-33 | 8, 10 | card › no brief; pending; failed load |
| AC-2, AC-23 | 1, 7, 8, 10 | api › generate and replace; card › generate, refresh |
| AC-4 | 5, 10 | budget › instructions ask what and why; card › summary |
| AC-5 | 10, 11 | card › Intent and Blast shown with and without a brief, Intent missing |
| AC-6, AC-7, AC-8 | 4, 10 | verify › severity order; card › severities, paths, expand |
| AC-9, AC-12, AC-13, AC-16, AC-52 | 4 | verify › one case per rule named in the spec |
| AC-11, AC-36 | 10 | card › focus order; empty lists |
| AC-17, AC-21 | 9, 11 | diff › collapsed group, file over 200 lines, both orders, regrouped file, map-only file; page › from both blocks |
| AC-18, AC-19 | 9, 12 | diff › scroll target is the line or the file; position checked live |
| AC-49 | 9 | diff › only the target file is marked |
| AC-22 | 7, 8, 10 | api › reads make 0 model calls; card › stored brief |
| AC-24 | 8, 10 | hook › pending survives unmount; card › old brief stays |
| AC-25 | 3, 7, 8, 10 | api › new commit seen by `GET /pulls/:id`; hook › reopen within 30 s, late answer; card › label |
| AC-26 | 3, 6, 7 | octokit › moving head; detail › atomic save; facts › one commit; api › head stored during generation |
| AC-27, AC-28, AC-39, AC-48 | 6, 10 | facts › each case named in the spec; card › each note |
| AC-29 | 7, 8, 10 | api › each reason; card › each reason |
| AC-30 | 7 | api › failure keeps the old brief |
| AC-31, AC-32 | 10 | card › banner cases |
| AC-34, AC-51 | 7, 10 | api › one HTTP call for a valid and an invalid answer, usage cases; card › "not reported" per value |
| AC-35, AC-42, AC-46 | 7 | api › model setting; one log record; other workspace |
| AC-40 | 2, 5, 10 | budget › each kind of cut; card › each note |
| AC-41 | 5, 6 | facts › planted hunk, finding and foreign document are absent |
| AC-43 | 7, 8, 10 | api › two parallel requests; card › message |
| AC-44 | 5 | budget › planted delimiter in description, path and document |
| AC-45, AC-50 | 10 | card › HTML and Markdown stay text; cost and tokens |
| AC-47 | 10, 12 | manual › compare with the design |

NFR tests:
- NFR-1: steps 2 and 5, budget.
- NFR-2, NFR-4 and NFR-7: step 7, api.
- NFR-3: step 4, verify.
- NFR-5: steps 10 and 12.

## Affected packages and modules
- `server/`
  - new module `modules/brief`
  - `reviews/repository`: atomic save of the PR detail
  - `pulls/routes.ts`: uses that save
  - `blast/service.ts`: a map for given paths
  - adapters `tokenizer`, `github`, `llm/openai`, `llm/anthropic`, `mocks`; `platform/errors.ts`
  - one new column, shared contract
- `reviewer-core/`
  - typed error for an invalid answer; no price estimate without token counts
- `client/`
  - hook `brief`, card `PrBriefCard`; `usePullDetail` always asks again
  - `OverviewTab`, `DiffTab`, `diff-viewer`, `page.tsx`, messages

## Constraints
- Edit shared contracts in `server/src/vendor/shared`, then copy. `diff -r` must be empty — `AGENTS.md`, "Cross-package rules".
- Never edit applied migrations; change the schema and run `pnpm db:generate` — `server/AGENTS.md:33`. Then run `pnpm db:migrate`, or a running dev server answers 500 — `server/INSIGHTS.md:75`.
- The client imports only types from `@devdigest/shared` — `client/AGENTS.md:28`.
- "Anything new the server needs must be exported from `src/index.ts`" — `reviewer-core/AGENTS.md`.
- `DrizzleQueryError.message` holds all parameters; never log it for a failed save — `server/INSIGHTS.md:71`.
- `jsonb` rejects NUL and lone surrogates — `server/INSIGHTS.md:79`.
- Lock the parent row before delete-and-insert — `server/INSIGHTS.md:29`.
- Finish every fallible read before the write — `server/INSIGHTS.md:46`.
- `withTimeout` only stops waiting, and waits without limit when given 0 or less — `server/src/platform/resilience.ts:14`.
- Latest review per agent uses the order `createdAt desc, id desc` — `server/INSIGHTS.md:44`.
- `invalidateQueries` does not restart a first load that is still running; cancel first — `client/INSIGHTS.md:51`.
- Sticky offsets under the PR header use `--pr-header-h` — `client/INSIGHTS.md:15`.
- Failed mutations already raise a toast; add no second one — `client/INSIGHTS.md:27`.
- "A new or changed handler in `routes.ts` that queries `container.db`" is a violation — `onion-architecture`.

## Skills for implementer
- `onion-architecture` — steps 2, 3, 5–7 — check: "I/O inside `reviewer-core/` or a module's `helpers.ts`."
- `fastify-best-practices` — steps 2–7 — check: "Schema-first: Define schemas for validation and serialization"
- `drizzle-orm-patterns` — steps 3, 6, 7 — check: "Use transactions for multi-step operations that must succeed together"
- `postgresql-table-design` — step 3 — check: "Non-volatile defaults are fast." (the new column is nullable, no default)
- `zod` — steps 1, 4 — check: "`object-optional-vs-nullable` - Distinguish optional() from nullable()"
- `ui-architecture` — steps 8–11 — check: "Hard-coded user-facing text instead of a `messages/en` key"
- `react-best-practices` — steps 8–11 — check: "NEVER store derived values in `useState` — compute during render"
- `next-best-practices` — steps 9–11 — check: "CSR bailout with `useSearchParams` and `usePathname`"
- `react-testing-library` — steps 8–11 — check: "Always call `userEvent.setup()` before rendering", if the package is installed; otherwise `fireEvent`, as in `DiffTab.test.tsx`

## Steps

Prefix for every `*.it.test.ts` run: `DOCKER_HOST=unix://$HOME/.colima/default/docker.sock TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE=/var/run/docker.sock`.

### 1. Replace the shared PrBrief contract
- Covers: AC-2, AC-6, AC-11, AC-27, AC-28, AC-39, AC-40, AC-51
- Package: `server/`, plus the copy in `client/`
- Files: modify `server/src/vendor/shared/contracts/brief.ts` · copy to `client/src/vendor/shared` · modify `server/test/contracts.test.ts`
- Change: replace `PrBrief`. Its only consumer is a type re-export in `client/src/lib/types.ts:33`.
  - `BriefFocusItem`: `file`, `line` (int ≥ 1), `reason` (not empty).
  - `BriefNote`:
    - `about`: intent | blast | documents | description | callers | files | line_ranges | symbols
    - `what`: missing | incomplete | other_commit | no_review | none_attached | shortened | omitted_budget | unusable
    - optional `path` and `count`
  - `PrBrief`:
    - `summary`
    - `risks`: ≤ 6, the `Risk` fields with non-empty title, explanation and `file_refs`
    - `review_focus`: ≤ 8
    - `notes`, `head_sha`, `model`, `generated_at`
    - `cost_usd`, `tokens_in`, `tokens_out`: each nullable
  - `PrBriefResponse`: `brief` (nullable), `outdated` (boolean).
- Skills: `zod`
- Test: contracts › accepts a full brief with null cost and tokens; rejects a risk without paths
- Verify: `./scripts/verify.sh server --files test/contracts.test.ts`, then `./scripts/verify.sh --rules`

### 2. Token count that never undercounts
- Covers: AC-40
- Package: `server/`
- Files: modify `src/adapters/tokenizer/index.ts` · create `test/tokenizer.test.ts`
- Change:
  - `Tokenizer.count(text, opts?: { upperBound?: boolean })`. The option is optional, so existing stubs still compile.
  - With `upperBound`, a failed encoder load gives the UTF-8 byte length instead of characters / 4.
  - For all callers, encode special tokens as plain text. Today a text with `<|endoftext|>` makes `encode` throw, which sets `broken` for the whole process (`:34-36`).
  - With `upperBound`, count an unbroken run of more than 200 letters, symbols or spaces by its bytes, as NFR-1 allows. The library's merge is quadratic per piece, so one long run would block the server.
- Skills: `onion-architecture`, `fastify-best-practices`
- Test: tokenizer › special token does not break later counts; byte fallback with non-Latin text; a 50,000-letter run finishes within 2 s and is not undercounted; ordinary text gets the exact count
- Verify: `./scripts/verify.sh server --files test/tokenizer.test.ts test/repo-intel-rank-map.test.ts`

### 3. Save PR files and their commit together
- Covers: AC-25, AC-26
- Package: `server/`
- Files: modify `src/db/schema/pulls.ts`, `src/modules/reviews/repository/pull.repo.ts`, `src/modules/reviews/repository.ts`, `src/modules/pulls/routes.ts`, `src/adapters/github/octokit.ts`, `src/platform/errors.ts` · generated migration · create `test/pull-detail.it.test.ts`, `test/octokit-pull-detail.test.ts`
- Change:
  - New nullable column `pull_requests.files_head_sha`.
  - `ReviewRepository.savePullDetail(prId, detail)`, one transaction:
    - lock the PR row;
    - replace files and commits;
    - update the body and stats as today;
    - set `head_sha` and `files_head_sha` to `detail.head_sha`.
  - `GET /pulls/:id` calls it instead of its inline writes (`routes.ts:222-256`). The response and the offline fallback stay.
  - `getPullRequest` reads the PR, then files, then commits (`octokit.ts:77-93`). Check that they belong together:
    - The last listed commit is the head: accept, with no extra request. This is the normal case, so the PR-list backfill (`routes.ts:98`) pays nothing more.
    - Otherwise (a push in between, or over 100 commits), read the PR once more. Same head: accept. Moved: repeat, at most 3 rounds.
  - If the head still moves after 3 rounds, throw `HeadMovedError` with the newest head. It is a plain `Error`, so `withRetry` does not repeat it.
  - On that error the route stores only `head_sha` (`ReviewRepository.saveHead`). It then shows the stored files with the new head. `files_head_sha` stays, so a brief made from those files is outdated, which is true.
- Skills: `drizzle-orm-patterns`, `postgresql-table-design`, `onion-architecture`, `fastify-best-practices`
- Test:
  - octokit › a normal load makes no extra request; over 100 commits makes one; a head that moves once is read again; a head that keeps moving throws with the newest head
  - detail › head and files move together; two parallel loads leave no duplicate files; a failed insert keeps the old files; `HeadMovedError` stores and returns the new head and keeps the files with their commit
- Verify: `./scripts/verify.sh server --files test/pull-detail.it.test.ts test/octokit-pull-detail.test.ts test/pulls-comments.it.test.ts test/integration.it.test.ts`

### 4. Check the model answer in code
- Covers: AC-6, AC-9, AC-12, AC-13, AC-16, AC-52
- Package: `server/`
- Files: create `src/modules/brief/constants.ts`, `src/modules/brief/helpers.ts`, `test/brief-helpers.test.ts`
- Change: pure functions.
  - `cleanText`: removes NUL and lone surrogates, then trims.
  - `BriefAnswer`: the schema sent to the model. No list limits; `line` is any integer; a summary empty after `cleanText` is invalid.
  - `changedLines(patch)`: added lines, or old numbers when the patch only deletes, or null without a patch. It skips `\ No newline` markers. Do not reuse `newLineNumbers`; it includes context lines (`diff-parser.ts:71-72`).
  - `verifyAnswer(answer, files, map)` → `{ risks, reviewFocus, dropped }`. Order: clean, filter paths, move lines, remove duplicates, sort risks by severity (stable), then cut to 6 and 8. A path that is both a PR file and a map file follows the PR file rule. `dropped` is only a number.
- Skills: `zod`, `fastify-best-practices`
- Test: verify › every case named in the spec for these ACs; NFR-3 with the high risk last and an invented file first
- Verify: `./scripts/verify.sh server --files test/brief-helpers.test.ts`

### 5. Build and budget the model input
- Covers: AC-4, AC-40, AC-41, AC-44
- Package: `server/`
- Files: create `src/modules/brief/prompt.ts`, `test/brief-budget.test.ts` · modify `src/modules/brief/constants.ts`
- Change:
  - `BriefFacts`:
    - title, description, intent
    - blast: summary, symbol names, callers as `file:line`
    - files: path, role, additions, deletions, ranges
    - documents
  - `buildBriefMessages(facts)`: one `wrapUntrusted` block per fact kind and one per document, paths inside the block. Send no endpoint, cron or caller names and no commit; AC-41 does not list them.
  - The instructions describe the delimiters in words. A literal tag there would break the "exactly one per fact" check of AC-44.
  - The title is cut to its first 256 characters, without a note (NFR-1).
  - `fitFacts(facts, count)` → `{ facts, notes }`.
    - It counts messages, the JSON schema from `toJsonSchema` and a small per-message overhead against 8,000.
    - It cuts in the order of NFR-1 and cuts text only between code points.
    - Documents are kept in order until the budget is reached, so later ones are not even counted.
  - Instructions, schema and a 256-character title must also fit in 8,000 bytes, for the byte fallback.
- Skills: `onion-architecture`, `fastify-best-practices`
- Test: budget › each fact oversized alone, all at once, with and without the encoding, non-Latin text; a long unbroken run; a title over 256 characters; a note per kind of cut; planted delimiters
- Verify: `./scripts/verify.sh server --files test/brief-budget.test.ts`

### 6. Collect the facts of one commit
- Covers: AC-26, AC-27, AC-28, AC-39, AC-41, AC-48
- Package: `server/`
- Files: create `src/modules/brief/repository.ts`, `src/modules/brief/service.ts`, `test/brief-facts.it.test.ts` · modify `src/modules/blast/service.ts`
- Change:
  - `BriefRepository.snapshot(workspaceId, prId)`: PR, repo and files in one `repeatable read` transaction. Commit = `files_head_sha`, or `head_sha` when null (EC-23).
  - `BriefRepository.reviewingAgents(prId)`: existing agents with a stored `kind = 'review'`, by name, then id. None left (also when the agent was deleted) gives `no_review`, as AC-39 now says.
  - `BlastService.mapFor(repoId, paths, log)`: extracted from `get`, which now calls it. The brief passes its snapshot paths, because `get` re-reads the files (`blast/service.ts:37`).
  - `BriefService.collect` uses `IntentService.get`, `mapFor`, `classifyFile` and `ProjectContextService.documentsForRun` per agent. Each document path is kept once, at its first position.
  - Notes: Intent missing or from another commit (still sent); map missing or incomplete; no review or no documents; unusable documents by path.
- Skills: `onion-architecture`, `drizzle-orm-patterns`, `fastify-best-practices`
- Test: facts › each case of these ACs. For AC-26, hold an uncommitted file refresh open during a collection and expect the old complete set.
- Verify: `./scripts/verify.sh server --files test/brief-facts.it.test.ts test/blast.it.test.ts`

### 7. Generate, store and serve the brief
- Covers: AC-2, AC-22, AC-23, AC-25, AC-26, AC-29, AC-30, AC-34, AC-35, AC-42, AC-43, AC-46, AC-51
- Package: `server/` and `reviewer-core/`
- Files:
  - create `src/modules/brief/routes.ts`, `test/brief.it.test.ts`
  - modify `src/modules/brief/service.ts`, `src/modules/brief/repository.ts`, `src/modules/index.ts`
  - modify `src/platform/errors.ts`, `src/platform/structured.ts`, `src/adapters/llm/openai.ts`, `src/adapters/llm/anthropic.ts`, `src/adapters/mocks.ts`
  - modify `reviewer-core/src/llm/structured.ts`, `reviewer-core/src/llm/openrouter.ts`, `reviewer-core/src/index.ts` · create `reviewer-core/test/openrouter.test.ts`
- Change:
  - **Routes.** `GET` and `POST /pulls/:id/brief`, both with response schema `PrBriefResponse`. `POST` takes the same `rateLimit` config as Intent (`intent/routes.ts:25`).
  - **Order in `generate`:** not-found check, in-memory lock per PR, collect, fit, one model call, verify, save, release the lock in `finally`.
  - **Call.** `resolveFeatureModel(…, 'risk_brief')`, `maxRetries: 0`, `maxTokens` 8,000, `timeoutMs` = time left. OpenRouter ignores `timeoutMs`, so only our own race counts.
  - **Time.** One start time per request:
    - One helper computes the time left and throws `brief_timeout` at 0 or less, before `withTimeout` is called.
    - Collection and the model call end by 85 s. No call starts after that, and a late answer never reaches the save.
    - The whole save runs in one race until 90 s, including the wait for a connection and for locks.
    - The last step inside the save transaction checks the clock and rolls back after 88 s. A save that was still waiting when the user got the timeout therefore undoes itself.
  - **Save.** Upsert `pr_brief.json` and read `head_sha` in the same transaction, so `outdated` needs no read after the write.
  - **Usage.**
    - A token count of 0 is stored as null: a real answer never has 0 tokens, and adapters return 0 for missing usage.
    - The cost is stored as the adapter gives it, so a cost the provider reported survives missing counts.
    - The OpenRouter and OpenAI adapters estimate a cost from prices only when both counts are known; otherwise it is null. Today they would give 0 (`openrouter.ts:107`, `openai.ts:122`).
  - **Failure reasons.** Typed errors, no matching on message text:
    - OpenRouter and the mock throw a new `StructuredOutputError` from `reviewer-core` for an answer that fails the schema.
    - OpenAI and Anthropic throw a new `InvalidModelAnswerError`, a subclass of `ExternalServiceError`. Code, status and details stay, so other routes answer as before.
    - Message texts stay, because Intent still matches them (`intent/service.ts:25`).

    | Error | Code |
    |---|---|
    | `ConfigError` while getting the provider | `brief_no_api_key` |
    | either typed error | `brief_invalid_answer` |
    | `TimeoutError`, or no time left | `brief_timeout` |
    | anything else from the model call, "no choices" included | `brief_provider_unavailable` |
    | any other error in the save | `brief_not_saved` |
    | generation already running | `brief_in_progress` (409, message from AC-43) |
    | anything else | `brief_failed` |

    All are new `AppError`s without `details`. 429 comes from the rate-limit plugin.
  - **Logs.** One `req.log` record per model call with the AC-42 fields and the dropped-item count. For a failed save, log only the database error code.
- Skills: `onion-architecture`, `fastify-best-practices`, `drizzle-orm-patterns`
- Test (api):
  - every case of these ACs
  - AC-34, AC-51 and the failure reasons use the real `OpenRouterProvider` with `baseURL` set to a local HTTP server that counts requests:
    - invalid JSON → invalid answer; 200 without choices → unavailable
    - no usage → all three values null; reported cost without counts → cost kept; reported cost 0 with counts → 0
  - NFR-2, with a faked clock as in `intent.it.test.ts:199`:
    - the model answers after the limit
    - collection uses up the time: no call starts
    - another transaction holds the `pr_brief` row: `brief_timeout`, and after the row is released the old brief is still stored
  - NFR-7 builds the app with `NODE_ENV=development`, because the limiter is off under `test` (`app.ts:113`)
  - NFR-4 searches `logStream` output and responses for planted strings
- Test (reviewer-core): openrouter › typed error for an invalid answer, plain error without choices, no estimate without counts
- Verify: `./scripts/verify.sh server --files test/brief.it.test.ts test/intent.it.test.ts test/conventions.it.test.ts test/routes-smoke.test.ts`, then `./scripts/verify.sh reviewer-core`

### 8. Client hooks
- Covers: AC-1, AC-2, AC-3, AC-22, AC-23, AC-24, AC-25, AC-29, AC-33, AC-43
- Package: `client/`
- Files: create `src/lib/hooks/brief.ts`, `src/lib/hooks/brief.test.tsx` · modify `src/lib/hooks/index.ts`, `src/lib/hooks/core.ts`
- Change:
  - `usePullDetail`: `staleTime: 0`, so every opening of the PR page asks the server, also within the default 30 s. The cached detail shows meanwhile. Only `page.tsx` uses this hook.
  - `usePrBrief(prId, headSha)`: key `["pr-brief", prId, headSha]`, so a new head refetches `outdated`. The previous data of the same PR stays as placeholder.
  - `useGenerateBrief(prId)` → `{ generate, pending, error }`, read from the last mutation state by `mutationKey`. A generation can take 90 s, so it must survive a tab change.
  - When a generation ends, with success or error: cancel running brief queries, invalidate this PR's brief, and return that promise. The generate answer is never written to the cache, so a late one cannot hide a newer "outdated". The stored brief comes from one cheap read.
- Skills: `ui-architecture`, `react-best-practices`, `react-testing-library`
- Test (hook):
  - reopening within 30 s asks for the detail again; a new head refetches the brief
  - the head changes during a generation, and the late answer says `outdated: false`: the shown brief is outdated
  - pending lasts until the new brief is read; pending and error survive an unmount
  - after an error, the stored brief is read again
- Verify: `./scripts/verify.sh client --files src/lib/hooks/brief.test.tsx`

### 9. Jump target in Files changed
- Covers: AC-17, AC-18, AC-19, AC-21, AC-49
- Package: `client/`
- Files: modify in `src/components/diff-viewer/`: `helpers.ts`, `index.ts`, `styles.ts`, `DiffViewer/DiffViewer.tsx`, `FileCard/FileCard.tsx`, `CodeLine/CodeLine.tsx` · modify `DiffTab/DiffTab.tsx`, `DiffTab/DiffTab.test.tsx`, `DiffTab/_components/DiffGroup/DiffGroup.tsx`, `messages/en/prReview.json` · create `src/components/diff-viewer/helpers.test.ts`
- Change:
  - `DiffTarget { path; line? }`, an optional prop from `DiffTab` through `DiffViewer` to `FileCard`.
  - **Open.** `DiffGroup` keeps only the user's choice in state; without one, it is open when its default says so or when it holds the target. This is computed on each render, so a target that moves into a mounted, collapsed group opens it. The target's `FileCard` starts open.
  - **One jump.** While a target waits and the smart diff is still fetching, show the skeleton, so files do not regroup after the jump. `FileCard` reports its row, or its top, to `DiffTab` when it mounts. `DiffTab` scrolls to the first report only. Toggling the order or a group later keeps the file open and marked but does not scroll again.
  - The jump also moves focus to the file without scrolling, because the clicked button is gone.
  - Row match: new-side number; in a file that only deletes, the old number of a deleted row. No line, or a line that is not shown, means the file top.
  - `scroll-margin-top` = `--pr-header-h` plus the group header.
  - Outline plus `aria-current` on the target file only.
  - A path missing from `files` shows the message with `role="status"`. If a detail refresh then adds the file, the jump happens.
  - `parsePatch` must skip `\ No newline` lines. Today it counts them as context (`helpers.ts:31-34`), so later numbers are off by one and the jump would miss.
- Skills: `ui-architecture`, `react-best-practices`, `next-best-practices`, `react-testing-library`
- Test:
  - diff › every case of these ACs; diff loads after the tab opens; file without diff text
  - diff › an old cached smart diff puts the target in another group: after the refetch it is open, visible and scrolled to once
  - diff › the target file appears only after a refresh and lands in a collapsed group: it opens
  - diff › toggling the order after the jump: still open and marked, no second scroll
  - helpers › marker line, same number on both sides, delete-only file
- Verify: `./scripts/verify.sh client --files "src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/DiffTab.test.tsx" "src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/_components/DiffGroup/DiffGroup.test.tsx" src/components/diff-viewer/helpers.test.ts`

### 10. PR Brief card
- Covers: AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-7, AC-8, AC-11, AC-22, AC-23, AC-24, AC-25, AC-27, AC-28, AC-29, AC-31, AC-32, AC-33, AC-36, AC-39, AC-40, AC-43, AC-45, AC-47, AC-48, AC-50, AC-51
- Package: `client/`
- Files: create `OverviewTab/_components/PrBriefCard/` with `PrBriefCard.tsx`, `index.ts`, `helpers.ts`, `constants.ts`, `styles.ts`, `PrBriefCard.test.tsx`, and `_components/` `RiskAreas`, `ReviewFocus`, `BriefNotes` · modify `messages/en/brief.json`
- Change:
  - Props: `prId`, `headSha`, `intent` and `blast` as slots, `onOpenFile(target)`.
  - States: loading; load error with Retry; no brief; first generation (skeleton); brief. Intent and Blast radius show in all of them.
  - A generation error shows its reason and Retry above the kept brief. Error codes map to `brief.json` keys, status 429 to "too many requests", unknown codes to a general text.
  - Banner: reuse `VerdictBanner` with `summary={null}`. `bannerReview(reviews)` picks the latest review per agent, drops those without a score, then takes the lowest; the newest wins a tie. Counts follow `ReviewRunAccordion.tsx:60,151`.
  - Risks: a button with `aria-expanded` for the explanation; file paths are separate buttons, always visible.
  - Cost through `formatCost`; null shows "not reported".
  - All model text is rendered as plain text and wraps.
- Skills: `ui-architecture`, `react-best-practices`, `next-best-practices`, `react-testing-library`
- Test: card › every case above, queried by role and name (NFR-5), under `IntlProvider` (NFR-6)
- Verify: `./scripts/verify.sh client --files "src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/_components/PrBriefCard/PrBriefCard.test.tsx"`

### 11. Wire Overview to Files changed
- Covers: AC-5, AC-17, AC-21
- Package: `client/`
- Files: modify `OverviewTab/OverviewTab.tsx`, `[number]/page.tsx` · create `[number]/page.test.tsx`
- Change:
  - `OverviewTab` renders `PrBriefCard` with `IntentCard` and `BlastRadius` in its slots; the description stays below.
  - `page.tsx` keeps the target in state, not in the URL (non-goal). An item click sets it and opens the `diff` tab.
  - The target is cleared whenever the URL's tab stops being `diff`: the cleanup of an effect that depends on `tab`. This covers the header, `onRunStart` (`page.tsx:138`) and browser navigation in one place. A cleanup inside `DiffTab` would clear the target at once in React's strict mode.
- Skills: `ui-architecture`, `react-best-practices`, `next-best-practices`, `react-testing-library`
- Test: page ›
  - a Review focus item and a risk path each open the right file; a map-only file shows the message
  - after leaving by a header tab, by starting a run and by a URL change, returning to Files changed shows no jump, outline or message
- Verify: `./scripts/verify.sh client --files "src/app/repos/[repoId]/pulls/[number]/page.test.tsx"`

### 12. Check in the running app
- Covers: AC-18, AC-19, AC-47
- Package: all
- Files: none
- Change: main session only; it makes one real, paid model call. Run `pnpm db:migrate` in `server/` first.
- Test (manual):
  - layout against the design, with long paths and reasons
  - the line and the file top land below both sticky headers
  - one full keyboard pass
  - screenshots
- Verify: `./scripts/verify.sh server client reviewer-core --it` with the prefix above; then stop dev and run `pnpm build` in `client/`

## Agent routing
- Step 1 — `implementer`, first and alone.
- Steps 2–7 — one `implementer` (server and reviewer-core).
- Steps 8–11 — a second `implementer` (client), in parallel with 2–7. It needs only step 1 and touches only `client/`.
- Step 12 — main session, after both.
- Then: `critic` (diff) + `security-reviewer` + `critic` (security) → `architecture-reviewer` → `doc-writer` → commit → `plan-verifier` (final). Where `/implement` defines another review order, follow it.

`critic` (security) applies because PR text and documents go into a prompt and the model's answer goes into the database.

## Contracts and migrations
- `PrBrief` replaced; `BriefFocusItem`, `BriefNote`, `PrBriefResponse` added; copied to the client in step 1. No port changes.
- One migration: nullable `pull_requests.files_head_sha`, by `pnpm db:generate`. `pr_brief` keeps its columns; the whole brief goes into `json`.

## Test plan
- `./scripts/verify.sh server client reviewer-core --it` with the colima prefix. Never a bare `pnpm test` in `server/`.

## Risks
- **`head_sha` is now also saved when a PR page opens.** Its readers are the Intent "outdated" label, the PR list status, review runs and GitHub comments. All want the newest commit, so labels only turn outdated sooner. Step 3 re-runs the existing tests.
- **A slow, older GitHub answer can be stored last.** The spec defines the head commit as the last stored answer, and the next page load corrects it. The list sync already behaves this way. The brief's own commit stays right.
- **One save outcome stays uncertain:** a commit sent before 88 s that the database does not confirm by 90 s. The user sees a timeout although the brief may be stored. No check on our side can rule this out. The client reads the stored brief again after any error, so the card shows the truth.
- **Review runs also use the changed cost estimate.** A run without usage data now shows an unknown cost instead of $0.
- **Comments and findings load after the jump and can shift the line.** Browser scroll anchoring should hold it; step 12 checks this.
- **A timed-out model call keeps running and is billed**, as for every call today (`server/INSIGHTS.md:131`). The lock is released, so a retry can overlap it.
- **Texts with many long unbroken runs can still slow counting.** Step 2 limits the worst single case.

## For architecture and security review
- `BriefService` uses the services of `intent`, `blast` and `project-context`, as `run-executor` already does for two of them.
- Check that no path sends provider error text, `details.raw` or a Drizzle message to the log or the client.
- The wording of a summary can still be influenced by PR text (EC-21); only paths and lines are checked.

## Decisions
- **In-memory lock.** The app assumes one API instance per database (`app.ts:83`), and a restart clears it, which satisfies EC-24.
- **0 tokens means unknown**, decided in the brief service. The shared port stays as it is.
- **For an invalid answer the log has no usage.** The adapters drop it when they throw, so it counts as "not known" under AC-42.
- **Two typed errors instead of one.** `reviewer-core` may not import server errors, and changing the OpenAI and Anthropic error to a plain one would turn other routes' 502 into 500.
- **`savePullDetail` lives in `ReviewRepository`**, which already owns PR reads and `markReviewed`. The rest of the legacy `pulls` route stays as it is.
- **85 / 88 / 90 s:** end of the model call, last moment to commit, answer to the user.
- **The target is component state**, because shareable links are a non-goal.

## Changes after critic
| Finding | What changed |
|---|---|
| 1. Older head over a newer one | No new mechanism. The spec now defines the head as the last stored answer; the risk is reworded. |
| 2. Time limit | Step 7: the whole save is in one race until 90 s and rolls itself back after 88 s; no wait is started with 0 or less; `statement_timeout` is gone. One uncertain case is listed under Risks. |
| 3. Re-read loop | Step 3: the commit list, already fetched, proves the normal case, so there is no extra request there. If the head keeps moving, the new head is stored and shown with the old files. |
| 4. Long runs counted by bytes | Step 2 stays; NFR-1 now allows it. Step 5 adds the 256-character title cut the spec now names. |
| 5. Failure reasons and usage | Step 7: typed errors and a mapping table; a reported cost is kept; no estimate without counts; usage lost on an invalid answer is "not known". `reviewer-core` is now affected. |
| 6. Error-safety boundary | Rejected by the critic; no change. |
| 7. Client cache | Step 8: the generate answer is never cached, the brief is read again instead; the PR detail is always asked for again on opening. |
| 8. Regrouped target | Step 9: a group's open state is computed on each render; the jump waits for the smart diff. |
| 9, 10. Schema types, verification matrix | Rejected by the critic; no change. |
| Noticed: order toggle jumps again | Step 9: `DiffTab` scrolls once per target. |
| Noticed: other ways to leave the tab | Step 11: the target is cleared when the URL's tab changes, whatever caused it. |
| S1–S5 | Handled in the spec. Steps 5 and 6 follow the new wording; no AC number changed. |
