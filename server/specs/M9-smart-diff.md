# M9 — Smart Diff: files grouped by role, findings inside the diff
Status: accepted

## Goal
On the PR page, "Files changed" groups files by role, in the order core → tests → wiring → docs → boilerplate. Each group header shows how many of its files have findings. After a review, each finding appears under its line in the diff, with Accept and Dismiss buttons. A toggle switches back to GitHub's original file order. Viewing the tab never calls an LLM.

## Acceptance criteria
- [ ] `GET /pulls/:id/smart-diff` → 200 body that passes `SmartDiffResponse`, enforced by `response: { 200: SmartDiffResponse }`. Groups come in fixed role order and empty groups are omitted. Files inside a group are sorted by path. `finding_lines` = sorted unique `start_line`s of that file's non-dismissed findings, taken from the latest `kind='review'` review of each agent. `split_suggestion = { too_big: false, total_lines: Σ(additions+deletions), proposed_splits: [] }`.
- [ ] The route works with zero reviews (all `finding_lines` are `[]`). It returns 404 for an unknown PR or another workspace's PR, and 422 for a bad id. It makes no LLM or GitHub call.
- [ ] `classifyFile(path)` is pure and passes the unit table, including `src/__tests__/__snapshots__/x.snap`→boilerplate, `.claude/skills/security/SKILL.md`→wiring, `e2e/README.md`→tests, `package.json` and `client/package.json`→wiring, `server/pnpm-lock.yaml`→boilerplate, and `client/src/foo/index.ts`→wiring.
- [ ] `SmartDiffRole` = `['core','tests','wiring','docs','boilerplate']` in both `brief.ts` copies. `diff -r server/src/vendor/shared client/src/vendor/shared` is empty.
- [ ] Smart order (the default) shows the non-empty groups in role order. Each header has a role colour square, a label, a short description, `● N` (only after a review) placed right before "N files", and a sticky position. Docs and boilerplate start collapsed. Files inside expanded groups follow `AUTO_EXPAND_MAX_LINES`.
- [ ] Original order renders `pr.files` exactly as today. The tab header reads "N files · +a −d".
- [ ] `● N` counts files with at least one non-dismissed finding. A file card with such findings shows a dot (no number) next to its path. The dot is separate from the MessageSquare comment counter.
- [ ] On an expanded file, a line matching `RIGHT:${start_line}` (`keysForLine`) gets a severity-coloured left bar plus a label on the right: blocker / warning / suggestion. Colours come from `SEV`. The `FindingCard` renders under that line, expanded, with working Accept/Dismiss. Dismissed findings render muted and do not count toward the dot or `● N`.
- [ ] A finding whose line is not in the patch is shown in an end-of-file block next to the anchored cards, never dropped; like them, it is hidden only when the user turns comments off.
- [ ] Finding cards follow the Show/Hide comments toggle. The toggle appears when there are comments or findings, and starts shown when the PR has findings.
- [ ] Before any review: an empty-state line ("review not run yet") and no `● 0` counters. After Run review, counters, dots and cards update without a reload.
- [ ] Every new or changed string lives in `client/messages/en/prReview.json` → `smartDiff`.

## Scope
- In: the server `smart-diff` module, the contract enum, the client hook, the DiffTab toggle and groups, findings in FileCard/CodeLine, i18n, a server README API line.
- Non-goals: the split suggestion logic (`too_big` is always false), `pseudocode_summary`, the L08 prompt filter, MCP and e2e changes, LEFT-side or `end_line` range anchoring, persisting the toggle state.

## Affected packages and modules
- `server/` — new `modules/smart-diff/` (constants, helpers, repository, service, routes), `modules/index.ts`, `vendor/shared/contracts/brief.ts`, tests.
- `client/` — vendor/shared copy; `lib/hooks/reviews.ts`; `DiffTab/` (incl. `_components/DiffGroup/`); `components/diff-viewer/` (DiffViewer, FileCard, CodeLine, new `findings.ts`, `FindingsOutsidePatch/`); `page.tsx`; `messages/en/prReview.json`.

## Constraints
- Shared contracts: edit the server copy, then `cp -R server/src/vendor/shared/. client/src/vendor/shared/` — `AGENTS.md:79`.
- A new module = `routes.ts` plus one entry in `modules/index.ts` — `server/AGENTS.md:17`, `server/src/modules/index.ts:28`.
- A response schema is enforced (a mismatch → 500), and zod validation errors → 422 — `server/INSIGHTS.md:56`, `:50`.
- "The PR's latest review" hides other agents' findings, so use the latest review per `(pr_id, agent_id)`. Precedent: `server/src/modules/pulls/routes.ts:124-138` (newest first, first one per agent, `kind='review'`) — `server/INSIGHTS.md:23`.
- `pr_files` exist only after `GET /pulls/:id` has run once, and that call deletes and re-inserts them (`pulls/routes.ts:222`) — `server/INSIGHTS.md:13`.
- Routes call the service only. drizzle stays in `repository.ts`. Helpers and constants stay pure — onion-architecture "Layers".
- `*.it.test.ts` = DB-backed, everything else hermetic — `server/AGENTS.md:22`. On colima, Docker needs env vars — `server/INSIGHTS.md:67`.
- Edit server files by hand in single quotes, no prettier — `server/INSIGHTS.md:11`.
- Client: `import type` only from `@devdigest/shared`, mirror values locally — `client/AGENTS.md:26`, `client/INSIGHTS.md:43`. `src/components` must not import from `app/` — ui-architecture "Placement".
- Strings come from `messages/en`. `@devdigest/ui` has no next-intl — `client/AGENTS.md:31-33`. `SEV` is exported from `@devdigest/ui` (`client/src/vendor/ui/primitives/index.ts:2`, `tokens.ts:6`).
- Return the invalidation promise from mutation `onSuccess` — `client/INSIGHTS.md:36`. No per-call `onError` just to notify — `client/INSIGHTS.md:25`.
- UI work needs a screenshot from the running app. Run `pnpm build` with dev stopped — `client/AGENTS.md:30`, `client/INSIGHTS.md:9,38`.
- No glob library is a direct dependency of server or client, so rules are RegExp literals. Add no dependency.

## Skills for implementer
- `onion-architecture` — steps 1, 3.
- `fastify-best-practices` — step 3 (schema-first route).
- `drizzle-orm-patterns` — step 3 (explicit columns, `inArray` for the findings query).
- `zod` — step 2.
- `ui-architecture`, `react-best-practices` — steps 4–6 (no value imports from `@devdigest/shared`; derived values computed during render, not stored in state).
- `next-best-practices` — step 5 (`page.tsx` is touched).
- `react-testing-library` — steps 4–6: mock at boundaries only; stub `fetch` as `BlastRadius.test.tsx:40-67` does; do not mock `@/lib/hooks`.

## Steps
### 1. Classifier (TDD)
- Package: `server/`. Files: create `src/modules/smart-diff/constants.ts`, `helpers.ts`, `test/smart-diff-helpers.test.ts`.
- **test-writer goes first**: the path→role table (red) from the AC cases, plus `README`, `docs/x.png`, `LICENSE`, `CHANGELOG.md`, `.github/workflows/ci.yml`, `tsconfig.base.json`, `.env.local`, `docker-compose.dev.yml`, `vite.config.ts`, `dist/app.js`, `server/build/x.js`, `a.min.js`, `x.generated.ts`, `yarn.lock`, `Cargo.lock`, `src/x.spec.ts`, `server/test/a.it.test.ts`, `src/test/util.ts`, `src/config.ts`→core, `server/src/modules/blast/service.ts`→core.
- Implementer: `SMART_DIFF_ROLE_ORDER = ['core','tests','wiring','docs','boilerplate'] as const`, and `CLASSIFY_RULES: { role, patterns: RegExp[] }[]` in the order boilerplate → tests → wiring → docs (core = no match). Basename patterns match at any depth. Directory patterns (`dist/`, `build/`, `e2e/`, `docs/`, `.github/`, `.claude/`, `test(s)/`, `__tests__/`, `__snapshots__/`) match a path segment at any depth.
- `classifyFile(path)`: first matching rule wins. Return type stays the local `(typeof SMART_DIFF_ROLE_ORDER)[number]` until step 2.
- Verify: `cd server && pnpm typecheck && pnpm exec vitest run test/smart-diff-helpers.test.ts`

### 2. Contract: five roles
- Files: `server/src/vendor/shared/contracts/brief.ts:184`, `server/test/contracts.test.ts:112`. Then copy shared to the client.
- `SmartDiffRole = z.enum(['core','tests','wiring','docs','boilerplate'])`. `classifyFile` now returns `SmartDiffRole` (type import). Test that `SMART_DIFF_ROLE_ORDER` equals `SmartDiffRole.options`.
- Contracts test: groups with `tests` and `docs` are accepted; `role: 'other'` is rejected.
- Verify: `cd server && pnpm typecheck && pnpm exec vitest run test/contracts.test.ts test/smart-diff-helpers.test.ts` · `cd client && pnpm typecheck` · `diff -r server/src/vendor/shared client/src/vendor/shared`

### 3. Route, service, repository, it-test
- Files: create `smart-diff/repository.ts`, `service.ts`, `routes.ts`, `test/smart-diff.it.test.ts`; modify `modules/index.ts`, `helpers.ts`, `test/smart-diff-helpers.test.ts`, `reviews/repository/review.repo.ts:62-66` (`reviewsForPull` orders by `createdAt desc, id desc`, so the client's newest-first list breaks ties the same way as `latestFindings`).
- repository `SmartDiffRepository(db)`:
  - `getPull(ws, prId)` — workspace-checked, as `blast/repository.ts:16`.
  - `getFiles(prId)` → `{path, additions, deletions}`.
  - `latestFindings(prId)` → `{file, startLine, dismissedAt}[]`: reviews `kind='review'`, newest first (`createdAt`, `id` desc), the first per `agentId ?? ''`, then findings `inArray(reviewId, ids)`.
- helpers: pure `buildSmartDiff(files, findings): SmartDiff`. Unit cases: role order, empty groups omitted, path sort, unique sorted `finding_lines`, dismissed findings excluded, a finding on a file outside the PR ignored, `total_lines` sum.
- service `SmartDiffService(container).get(ws, prId)` → `NotFoundError` when there is no pull; otherwise repo calls → `buildSmartDiff`.
- route `GET /pulls/:id/smart-diff`, `{ params: IdParams, response: { 200: SmartDiffResponse } }`: `getContext` plus one service call. Register `smartDiff` in `modules/index.ts`.
- **it-test (test-writer may write it, implementer runs it)**: insert its own PR with `pr_files` (`src/a.ts`, `src/a.test.ts`, `pnpm-lock.yaml`, `README.md`) so seeded reviews don't interfere.
  - (a) No reviews → 200, passes `SmartDiffResponse.parse`, groups `core,tests,docs,boilerplate`, all `finding_lines` empty.
  - (b) Agent A has an old review (line 3) and a new one (line 7), and agent B has line 2 → `finding_lines` for `src/a.ts` = `[2,7]`.
  - (c) A `kind='summary'` review is ignored.
  - (e) No outbound call: the mock LLM and GitHub adapters record no call during the request (or, if mocks keep no call log, the service takes no adapter from the container — architecture-reviewer checks).
  - (d) Unknown uuid → 404; another workspace's PR → 404 (as `blast.it.test.ts:114`); `not-a-uuid` → 422.
- Verify: `cd server && pnpm typecheck && pnpm exec vitest run test/smart-diff.it.test.ts test/smart-diff-helpers.test.ts`

### 4. Client: groups + toggle
- Files: modify `client/src/lib/hooks/reviews.ts`, `DiffTab/DiffTab.tsx`, `client/messages/en/prReview.json`. Create `DiffTab/helpers.ts` (+ `helpers.test.ts`), `DiffTab/constants.ts`, `DiffTab/DiffTab.test.tsx`, and `DiffTab/_components/DiffGroup/` (`DiffGroup.tsx`, `index.ts`, `DiffGroup.test.tsx`).
- `useSmartDiff(prId)`: key `["smart-diff", prId]`, `api.get<SmartDiffResponse>`.
- `DiffTab/constants.ts`: `ROLE_ORDER` (local mirror of the five values); `ROLE_META[role] = { color, labelKey, descKey, defaultOpen }`. Docs and boilerplate start closed. Colours use existing CSS vars, no new palette.
- `helpers.ts` (pure): `orderedGroups(smartDiff, prFiles)` → `{role, files: PrFile[]}[]`. Group paths and their order (sorted by path) come from the server; each path is mapped to its `PrFile`. Server paths missing from `pr.files` are skipped. `pr.files` missing from every group are appended to `core`, never dropped.
- `DiffGroup` props: `{ role color, label, description, filesCount, filesWithFindings: number | null, defaultOpen, children }`. Header is a `button` with `aria-expanded`, `position: sticky`. `● N` renders only when `filesWithFindings !== null`, before "N files", with an `aria-label`. Text arrives as props.
- DiffTab:
  - Toggle Smart order / Original order (`Button`s, `aria-pressed`, local state, default smart).
  - Header "N files · +a −d", summed from `files`.
  - Smart order renders one `DiffGroup` per group, wrapping `DiffViewer` with that group's files. While loading, `Skeleton`; on error, `ErrorState` with retry, and Original order still works.
  - Move "Files changed" and Show/Hide comments into `smartDiff` keys: `testsLabel`, `docsLabel`, `coreDesc`, `testsDesc`, `wiringDesc`, `docsDesc`, `boilerplateDesc`, `smartOrder`, `originalOrder`, `header`, `showComments`, `hideComments`.
- Tests: helpers (group order, path order inside a group, leftovers go to core); DiffGroup (collapsed hides children; `● N` hidden when null); DiffTab with `fetch` stubbed (`/pulls/p1/smart-diff`, `/pulls/p1/comments`, `/pulls/p1/reviews`): role labels in order; the lock file sits under Boilerplate and is hidden until clicked; the README is hidden under Docs; Original order shows GitHub order; a failing `/smart-diff` shows ErrorState in Smart order while Original order still renders the files.
- Verify: `cd client && pnpm typecheck && pnpm test`

### 5. Client: findings in the diff
- Files: create `components/diff-viewer/findings.ts` (+ `findings.test.ts`) and `components/diff-viewer/FindingsOutsidePatch/`. Modify `DiffViewer.tsx`, `FileCard.tsx`, `CodeLine.tsx`, `DiffTab.tsx`, `DiffTab/helpers.ts`, `lib/hooks/reviews.ts`, `page.tsx`, `prReview.json`.
- `findings.ts`: `DiffFindingApi = { byFile: Map<string, FindingRecord[]>; show: boolean; renderFinding: (f: FindingRecord) => ReactNode }` (`FindingRecord` type import); `findingKey(f)` = `lineKey("RIGHT", f.start_line)`; `partitionFindings(findings, renderedKeys)` → `{ matched: Map, outside: FindingRecord[] }`, mirroring `partitionThreads` (`comments.ts:89`); `topSeverity(findings)` over non-dismissed findings only, with a local `SEV_RANK` (CRITICAL > WARNING > SUGGESTION; `components/` cannot import the route-local rank in `FindingsPanel/constants.ts:15`). A line whose findings are all dismissed gets no bar or label; its muted cards still render.
- Single findings source, in `DiffTab/helpers.ts` (pure, tested): `latestReviewFindings(reviews)` takes the first `kind==='review'` per `agent_id ?? ''` from newest-first `usePrReviews` data; `findingsByFile`, `filesWithFindings(groupFiles, byFile)` (non-dismissed only), `hasReview`. This one source drives the dot, `● N`, line bars and cards. The server `finding_lines` is not read by the UI.
- `FileCard`: dot next to the path when the file has non-dismissed findings (`aria-label` from messages). Rendered keys feed `partitionFindings`; `CodeLine` gets `findings` for its line. End-of-file `FindingsOutsidePatch` block, styled like `OutdatedComments`, shows when `show` is on.
- `CodeLine`: when the line has findings, a left bar in `SEV[top].c` and a right label (`smartDiff.sevBlocker` / `sevWarning` / `sevSuggestion`), always visible. Cards via `renderFinding` only when `show` is on.
- `DiffViewer` threads `findings?: DiffFindingApi` through; use `key={f.path}` instead of the index key.
- DiffTab: `renderFinding` → `<FindingCard f defaultExpanded onAction={(a) => action.mutate({findingId, action: a, prId})} pending repoFullName headSha />`; add `repoFullName` and `headSha` props from `page.tsx`. `show = showComments`, where `showComments` is the user's explicit choice (`boolean | null`, initially `null`) falling back to `findingsCount > 0` — derived during render, no effect. The toggle shows when `comments + findings > 0`, with the count as the sum. Both orders get findings.
- Invalidation: the UI reads only groups and paths from `["smart-diff", prId]`, which reviews do not change, so review mutations do not invalidate it (the existing `["reviews", prId]` invalidations already refresh every finding-driven piece). `onRunDone` only fires while FindingsTab is mounted (`FindingsTab.tsx:99`), so add `useRefreshReviewsOnRun(prId, reviewRunning)` next to `useRefreshIntentOnRun` (`intent.ts:27`, `page.tsx:63`), invalidating `["reviews", prId]` when the running flag flips to false.
- Tests: `findings.test.ts` (matched vs outside, top severity); helpers (latest per agent, dismissed excluded from counts); DiffTab RTL (dot and `● 1` after reviews load; after Show comments the finding title sits right after line N's row; off-patch finding in the end block; dismissed finding muted, not counted and without a bar; Accept POSTs `/findings/:id/accept` and Dismiss POSTs `/findings/:id/dismiss`, and the refetched state shows; a review with zero findings shows no empty-state line and no `● N`, unlike no review at all).
- Verify: `cd client && pnpm typecheck && pnpm test`

### 6. Empty state + polish
- When `!hasReview`: one `smartDiff.notReviewed` line under the header, and `filesWithFindings = null` for every group.
- Remaining keys go to messages. Check the sticky header and screenshot both orders in the running app (seed PR #482 and one reviewed real PR).
- **test-writer**: gap-fill RTL for the empty state, and counters changing after the reviews refetch without a remount.
- Verify: `./scripts/verify.sh server client --it`; `cd client && pnpm build` (dev stopped); e2e flow `e2e/specs/05-pr-diff.flow.json` still finds `src/config.ts` (core, expanded).

### 7. Docs (doc-writer)
`server/README.md` API map: add `GET /pulls/:id/smart-diff`. Spec `Status` → done after verification.

## Contracts and migrations
- `SmartDiffRole` enum extended (step 2), followed by the `cp -R` copy step. `SmartDiffResponse = SmartDiff` already exists (`review-api.ts:64`).
- No schema change, no migration.

## Test plan
- `server/`: `pnpm typecheck`; unit `pnpm exec vitest run --exclude '**/*.it.test.ts'`; integration `pnpm exec vitest run test/smart-diff.it.test.ts` (Docker).
- `client/`: `pnpm typecheck`, `pnpm test`, `pnpm build`, live screenshots.
- All of it: `./scripts/verify.sh server client --it`.

## Risks
- A detail refetch rewrites `pr_files` while smart-diff reads them, so groups can briefly miss paths. Mitigation: leftovers go to `core` (helpers test).
- Sticky headers inside the AppShell scroll container may not stick. Mitigation: live check in step 6.
- Index-based `key` in `DiffViewer` (`DiffViewer.tsx:28`) resets the open state when lists change. Use `key={f.path}`.
- Huge PRs: the per-line lookup is a Map and the partition is O(lines + findings) per file.

## Known limits
- `pr_files` delete + insert in `GET /pulls/:id` is not transactional (`pulls/routes.ts:222-233`); a smart-diff read in between can return partial groups. The core fallback keeps every file visible; a wrong role lasts until the next refetch. Fix in its own ticket (wrap the rewrite in a transaction).
- `pr_files.pr_id` and `reviews.pr_id` have no index (`db/schema/pulls.ts:36-45`, `reviews.ts:10-27`); the existing list and `reviewsForPull` already scan the same way. Own ticket if PR counts grow.
- `useRefreshReviewsOnRun` keys on the active-runs flag; a run that finishes before the first active-runs refetch sees `running` would be missed (Codex, unverified). Checked live in step 6; if it reproduces, also invalidate `["reviews", prId]` when the run's SSE stream ends.

## For architecture and security review
- The route exposes only paths, counts and line numbers of the caller's workspace PR. Workspace check is via `getPull`.
- Finding rationale and suggestion render through the existing `Markdown` in `FindingCard` (no new HTML path).

## Decisions
1. `DiffGroup` is colocated under `DiffTab/_components/DiffGroup/` (single consumer, ui-architecture "Placement"), not in `components/diff-viewer/`.
2. The server `finding_lines` excludes dismissed findings, the same rule as the UI counters, so L08 sees one definition of "file with findings".
3. Empty groups are omitted server-side (the contract and the prototype allow it).
4. Directory patterns (`dist/`, `build/`, `docs/`, `e2e/`, …) match at any depth, so `server/dist/x.js` is boilerplate. Basename `index.ts`/`index.js` → wiring, including entry points such as `server/src/index.ts`.
5. Findings of every `kind` (incl. `lethal_trifecta`) are shown when they carry a file and line. Only `start_line` on the RIGHT side is anchored; deleted-line findings land in the end block.
6. `useRefreshReviewsOnRun` is added because `onRunDone` alone misses a run that finishes while Files changed is open.
7. Show/Hide comments starts shown when the PR has findings, hidden otherwise (today it always starts hidden, `DiffTab.tsx:21-22`). The default follows the data until the user clicks the toggle; after that their choice sticks for the tab's lifetime.
