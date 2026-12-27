# client/ insights

Append-only — written via the engineering-insights skill.

## What Works

## What Doesn't Work

- 2026-12-02 — Don't run `pnpm build` while `pnpm dev` is up: both write `.next/`, and the dev server then serves an empty page (bare container + alert in the a11y tree). Stop dev first, or after the build `rm -rf .next` and restart dev (`package.json:7`)

- 2026-12-03 — An absolutely positioned popover inside the agent editor was clipped: the wrapper had `flex: 1` but was not a flex container, so the editor body (`overflow: auto`) shrank to its content and cut everything past it. Before adding a popover inside a scroll pane, check the pane actually stretches (`src/app/agents/[id]/page.tsx:118`)

- 2026-12-04 — A single Bash call that stops dev with `pkill -f "next dev"`, builds and then runs `rm -rf .next` was denied by the auto-mode classifier. Run separate steps instead: `kill` the PID from `lsof -ti tcp:3000`, then `pnpm build`, then `git check-ignore .next && rm -rf .next` (`package.json:7`)

- 2026-12-20 — Don't give new chrome on the PR page `position: sticky; top: 0`: `PrDetailHeader` is itself sticky at `top: 0` with `zIndex: 5`, so the element sticks hidden under it (vitest can't see this; the live check did). Use `top: var(--pr-header-h, 0px)`, which the header keeps equal to its own height (`src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/_components/DiffGroup/DiffGroup.tsx:21`, `src/app/repos/[repoId]/pulls/[number]/_components/PrDetailHeader/PrDetailHeader.tsx:44`)

## Codebase Patterns

- 2026-12-03 — `SkillDrawer` seeds its draft in a `useState` initializer, so when an async result (an import preview) switches an already-open drawer to another mode the form keeps stale values; key the drawer by mode family (`key={mode === "import" ? "import" : "skill"}`) so it remounts (`src/app/skills/_components/SkillsListView/SkillsListView.tsx:44`)

- 2026-12-02 — `FormField`'s `<label>` is not tied to its input (no `htmlFor`), so fields have no accessible name and `getByRole("textbox", { name })` finds nothing; name each control itself — `aria-label` on `TextInput`, the `label` prop on `Textarea`/`SelectInput`/`Toggle` (`src/vendor/ui/kit/FormField.tsx:19`, `src/app/skills/_components/SkillsListView/_components/SkillDrawer/_components/SkillForm/SkillForm.tsx:29`)

- 2026-12-02 — When building a partial PUT from a form, compare the raw field to the stored value and trim only fields the user touched; trimming before comparing sends untouched fields whose stored value has surrounding whitespace (e.g. markdown ending in `\n`) and bumps the skill version for nothing (`src/app/skills/_components/SkillsListView/_components/SkillDrawer/helpers.ts:17`)

- 2026-12-03 — A mutation that sends a whole set built from queries (e.g. an agent's skill links) must not be reachable until every source query has data: `data ?? []` while loading makes the set look empty, and one click replaces it with a single item, wiping the rest. Render Skeleton/ErrorState until all queries succeed (`src/app/agents/[id]/_components/AgentEditor/_components/SkillsTab/SkillsTab.tsx:23`)

- 2026-12-03 — Every failed mutation already gets a toast with the server's message from the global `MutationCache.onError`, so don't add a per-call `onError` just to notify; a review agent on PR #3 called a missing `onError` on the import preview a bug, and it was a false positive. Add a per-call `onError` only for local UI state (`src/lib/providers.tsx:41`)

- 2026-12-04 — `Modal` and `Drawer` each close on Escape through their own `document` keydown listener, with no stack. A Modal opened inside a Drawer (the prompt fullscreen in `RunTraceDrawer`) closes together with the Drawer on one Escape. If only the top layer should close, add a shared overlay stack (`src/vendor/ui/kit/Modal.tsx:19`)

- 2026-12-04 — The active repo comes from the URL path, then `localStorage["dd-repo"]`, then the first repo from the API, so a fresh browser (Playwright, e2e, a demo recording) shows `acme/payments-api` on repo-less pages like /skills and /agents; seed `dd-repo` with the repo id in an init script before the first page load (`src/lib/repo-context.tsx:31`)

- 2026-12-17 — `POST /repos/:id/resync` only enqueues a job, so anything shown from the index stays stale after a Re-index click. Remember the index `updatedAt` at click, poll `useRepoIntelStatus(repoId, true)` until it changes, then invalidate the dependent query; Codex caught the stale map on the Blast radius block (`src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/_components/BlastRadius/hooks/useReindex.ts:12`)


- 2026-12-20 — Shared `src/components/diff-viewer` takes its strings from `shell.diffViewer`, never a route namespace like `prReview`; an RTL test that renders it must pass the whole `messages/en/shell.json`, not a hand-picked subset, or new keys fail as `MISSING_MESSAGE` (`src/components/diff-viewer/CodeLine/CodeLine.tsx:52`, `src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/DiffTab.test.tsx:68`)

- 2026-12-21 — Supersedes 2026-12-20 "an RTL test that renders diff-viewer must pass the whole shell.json": wrap every test tree in `IntlProvider` from `@/test/intl`, which loads every namespace through the app's own `loadMessages`, so no test picks namespaces or imports `messages/en/*.json` (`src/test/intl.tsx:5`)

- 2026-12-22 — `if (!data)` is not an error check for a list that gets invalidated: when the refetch fails, TanStack keeps the old `data` and sets `isError`, so the page showed the old list next to a success message with no Retry. Check `isError || !data` when stale data would mislead; Codex caught it (`src/app/repos/[repoId]/context/_components/ProjectContextView/ProjectContextView.tsx:30`)

- 2026-12-23 — With `staleTime: 0` a query refetches on every mount, and a failed background refetch sets `isError` while the cached `data` stays; a full-screen `isError || !data` check then replaces a page the user is reading. Check only `!data` when the old data is still useful, unlike the invalidated list of 2026-12-22 (`src/app/repos/[repoId]/pulls/[number]/page.tsx:119`, `src/lib/hooks/core.ts:118`)

## Tool & Library Notes

- 2026-12-03 — TanStack Query v5 awaits a promise returned by the `useMutation`-level `onSuccess` before it runs the `mutate(…, { onSuccess })` callback. Return the invalidation promise from the hook (`Promise.all` of `invalidateQueries`), and the caller sees refetched data, e.g. `view(created.id)` finds the new skill with no drawer flicker. A `void` invalidate breaks that (`src/lib/hooks/skills.ts:21`)

- 2026-12-13 — The `.next` clash needs dev and build running at the same time: stopping dev, running `pnpm build`, then starting `pnpm dev` again served pages fine with no `rm -rf .next` (checked live on `/skills`) (`package.json:7`)
- 2026-12-13 — `@devdigest/ui` `Tabs` renders plain `<button>`s with no `role="tab"`, so `getByRole("tab")` finds nothing; query `getByRole("button", { name: /Label/ })` (`src/vendor/ui/kit/Tabs.tsx:25`, `src/app/skills/[id]/_components/SkillEditorView/SkillEditorView.test.tsx:74`)

- 2026-12-20 — `@devdigest/ui` `Button`'s `active` prop only changes the `tertiary` kind; on `secondary` both halves of a segmented toggle look the same. Build toggles from `kind="tertiary"` buttons inside a bordered wrapper (`src/vendor/ui/primitives/Button.tsx:52`)

- 2026-12-22 — `invalidateQueries` does not restart a query whose first load is still running (no `data` yet): TanStack keeps that request, so its answer can predate the mutation and stays on screen as fresh. When a mutation can finish during another view's first load, `await qc.cancelQueries(...)` before invalidating (`src/lib/hooks/project-context.ts:42`)

- 2026-12-27 — `TextInput` sets `outline: none` inline, which beats the global `:focus-visible` ring, so a keyboard user sees no focus on it. For `type="date"` use a plain `<input>` inside a `<label>`: it keeps the ring and gets its accessible name; its calendar icon follows the theme through `color-scheme` (`src/vendor/ui/styles.css`, `src/components/agent-stats/_components/PeriodPicker/PeriodPicker.tsx:50`)

- 2026-12-27 — Recharts `Pie` puts `tabindex="0"` on its group by default, a tab stop without a name. A chart whose legend already says everything gets `rootTabIndex={-1}`, `accessibilityLayer={false}` and an `aria-hidden` wrapper; `isAnimationActive={false}` lets jsdom tests see the slices (`src/vendor/ui/charts/Donut.tsx:40`)

## Recurring Errors & Fixes

- 2026-11-22 — `Module not found: Can't resolve './contracts/findings.js'` (from `src/vendor/shared/index.ts`) in the Next dev build means a component imports a runtime VALUE from `@devdigest/shared` (e.g. `Severity.options`); tsc and vitest still pass because vite resolves `.js`→`.ts`, webpack does not. Use only `import type` from `@devdigest/shared` and mirror values locally, then check the page in the running app (`src/app/repos/[repoId]/pulls/[number]/_components/FindingsPanel/constants.ts:4`, precedent `src/lib/feature-models.ts:5`)

- 2026-12-04 — `/settings` returns the Next 404 page: there is no index route, only `/settings/:section`. Link or navigate to `/settings/api-keys`; Feature Models is a section link from there (`src/app/settings/[section]/page.tsx:3`)

- 2026-12-17 — Empty repos/runs/settings with the API up and the data intact → check the URL: opening the Next "Network" address (`http://192.168.x.x:3000`) makes every API call fail with `403 forbidden_origin`, because the API only allows `localhost`/`127.0.0.1` origins. Open `http://localhost:3000`; don't widen the allow-list, the API has no auth (`../server/src/platform/config.ts:98`)

## Session Notes

### 2026-11-22
- M2 severity counters: run filter in `FindingsPanel`, FINDINGS column + `FindingsPopover` in the PR list, `SeverityCount` in `@devdigest/ui`; the shared runtime-import build break was caught only in the running app (`src/vendor/ui/primitives/Badge.tsx:91`).

### 2026-12-02
- M3.1 Skills page: `/skills` card grid + preview Drawer, `N skills` on agent cards; live check caught `1 skills` and the `build`-vs-`dev` `.next` clash (`src/app/skills/_components/SkillsListView/SkillsListView.tsx:12`).
- M3.2 skill editor (`specs/M3-skill-editor.md`): `SkillDrawer` view/edit/create modes, Add Skill, delete with in-footer confirm; Codex caught the trim-before-compare spurious version (`src/app/skills/_components/SkillsListView/_components/SkillDrawer/SkillDrawer.tsx:17`).

### 2026-12-03
- M3.3 Skills tab in the agent editor (`../server/specs/M3-agent-skills.md`): ordered links with per-agent enable, multi-select Link, `≈ N tokens` per trace prompt block; Codex caught the load-race wipe (`src/app/agents/[id]/_components/AgentEditor/_components/SkillsTab/SkillsTab.tsx:23`).
- M3.4 skill import (`../server/specs/M3-skill-import.md`): Add Skill menu, `.md`/`.zip` preview in the drawer, "needs vetting" badge; dropped unused template copy that promised "untrusted data" wrapping (`src/app/skills/_components/SkillsListView/SkillsListView.tsx:26`).
- M3.5 (`../docs/experiments/m3-5-test-quality-skills.md`): using the UI for the lab surfaced two bugs tests could not — the clipped Link skill panel and a skill count that ignored per-agent enable (`src/app/agents/[id]/page.tsx:118`).
- Agent runs on PR #3: 1 of 6 findings was real (an untested `type` branch, now covered); the rest missed the global mutation toast, the FK cascade and TanStack's awaited `onSuccess` (`src/app/skills/_components/SkillsListView/_components/SkillDrawer/helpers.test.ts:51`).

### 2026-12-04
- M4 Conventions page (`../server/specs/M4-conventions.md`): accept / edit / reject cards, Re-scan, and "Accept as Skill (N)" modal → `convention`/`extracted` skill. Checked live end to end: extract → skill → linked to General Reviewer → in the trace prompt (`src/app/repos/[repoId]/conventions/_components/ConventionsView/ConventionsView.tsx:15`).

### 2026-12-13
- Round-2 follow-ups: `/skills/:id` page (Config / Preview / Versioning with diff + restore); Codex caught that an O(n·m) line diff freezes at the 50 000-char body limit — common head/tail trim + a cell cap fixed it (`src/app/skills/[id]/_components/SkillEditorView/_components/VersionsTab/helpers.ts:13`).

### 2026-12-17
- Blast radius block on the Overview tab (`../server/specs/M6-blast-radius.md`), built by a subagent and finished here; the running app showed long caller paths pushing the caller name out of the box, which tests could not (`src/app/repos/[repoId]/pulls/[number]/_components/OverviewTab/_components/BlastRadius/BlastRadius.tsx:91`)


### 2026-12-20
- M9 Smart Diff on Files changed (`../server/specs/M9-smart-diff.md`): role groups, findings inline via the `renderFinding` render-prop, reviews refetched when a run ends on any tab; the live check caught the hidden sticky header, a toggle with no active state and `● 0` (`src/lib/hooks/reviews.ts:39`)

### 2026-12-22
- SPEC-02 Context tab: no optimistic state, the last stored set is always shown; opening the tab with 500 documents took 319 ms p95 on the dev server (`src/app/agents/[id]/_components/AgentEditor/_components/ContextTab/ContextTab.tsx:16`)

### 2026-12-22 (SPEC-03)
- The Context tab is shared by the agent and skill editors and moved to `src/components/context-tab`; older entries here cite its former path under `AgentEditor/_components/ContextTab` (`src/components/context-tab/ContextTab.tsx:17`)

## Open Questions
- 2026-12-22 — Controls disabled during a save drop keyboard focus to `<body>`; Chrome's next Tab continues from the same place, which after a move is a neighbouring row, so moving one document several places means finding it again each time. jsdom does not show it. Consider `aria-disabled` with a guard, or restoring focus after the save (`src/app/agents/[id]/_components/AgentEditor/_components/ContextTab/_components/AttachmentEditor/_components/DocumentRow/DocumentRow.tsx:84`)
