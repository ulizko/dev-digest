# Smart diff: grouped files and findings in the diff

How the "Files changed" tab groups a PR's files by role and shows review
findings under their lines. Explanation, not reference: the route contract is in
[`server/README.md`](../../server/README.md), the design in
`server/specs/M9-smart-diff.md`.

## Data flow

```mermaid
flowchart LR
  subgraph Server
    R["GET /pulls/:id/smart-diff"] --> S["SmartDiffService"]
    S --> REPO["SmartDiffRepository<br/>pr_files + latest review per agent"]
    S --> B["buildSmartDiff"]
    B --> C["classifyFile"]
  end
  subgraph Client
    H1["useSmartDiff<br/>groups + paths only"] --> OG["orderedGroups"]
    H2["usePrReviews<br/>newest first"] --> LF["latestReviewFindings"]
    LF --> BF["findingsByFile"]
    OG --> DT["DiffTab"]
    BF --> DT
    DT --> DG["DiffGroup<br/>group count"]
    DT --> DV["DiffViewer<br/>findings.renderFinding"]
  end
  R -. "HTTP" .-> H1
```

The server does not feed findings to the UI: the client reads only group roles
and file paths from `useSmartDiff`. Everything about findings comes from
`usePrReviews`.

## Server

### Classification rules

`classifyFile(path)` is pure and takes the first matching rule; a path matching
no rule is `core` (`server/src/modules/smart-diff/helpers.ts:5-8`). Rules are
checked in this order (`server/src/modules/smart-diff/constants.ts:5-41`):

1. boilerplate: lock files, `dist/` `build/` `__snapshots__/` directories at any
   depth, `.snap`, `.min.js`, `.generated.*`
2. tests: `*.test.*` / `*.spec.*`, `e2e/` `test/` `tests/` `__tests__/`
   directories
3. wiring: `package.json`, `index.*` files, `.github/` `.claude/`,
   `tsconfig*.json`, `.eslintrc*`, `.env*`, `docker-compose*`, `*.config.*`
4. docs: `*.md` / `*.mdx`, `docs/`, README / LICENSE / CHANGELOG
5. everything else: core

Order matters because patterns overlap. Three cases are contested and the order
decides them (listed as acceptance cases in the spec):

- `src/__tests__/__snapshots__/x.snap` is boilerplate, not tests: generated
  output is noise even inside a test directory, so boilerplate is checked first.
- `.claude/skills/security/SKILL.md` is wiring, not docs: it configures the
  agent tooling, so wiring is checked before docs.
- `e2e/README.md` is tests, not docs: it belongs to the e2e package, so tests
  are checked before docs.

`package.json` (any depth) is wiring: it is configuration of a package, not
logic, and not a lock file. `index.ts` / `index.js` are wiring too, including
entry points such as `server/src/index.ts`.

### The classifier has no HTTP dependency

`constants.ts` and `helpers.ts` import only types from the module's repository
and the shared contract, so a later prompt-filtering feature (L08) can call
`classifyFile` before prompt assembly without going through the route. The route
only calls the service (`routes.ts:12-19`); `SmartDiffService` takes only
`container.db` (`service.ts:10-12`), so the request makes no LLM or GitHub call.

### Latest review per agent

`SmartDiffRepository.latestFindings` takes `kind='review'` reviews ordered by
`createdAt desc, id desc`, keeps the first one per `agentId` (`null` counts as
one agent), and loads the findings of those reviews
(`repository.ts:35-52`). Dismissed findings are dropped when
`finding_lines` is built (`helpers.ts:13`). Findings on files that are not in
the PR are ignored, because `finding_lines` is looked up per PR file.

The client applies the same rule in `latestReviewFindings`
(`DiffTab/helpers.ts:27-38`): first `kind==='review'` per `agent_id ?? ''` in the
newest-first list. For both to agree, `reviewsForPull` uses the same tie-break
`createdAt desc, id desc` (`server/src/modules/reviews/repository/review.repo.ts:66`).

## Client

Under `client/src/app/repos/[repoId]/pulls/[number]/_components/DiffTab/`:

- Smart order is the default; a toggle switches to the original file order
  (`DiffTab.tsx:31`, `:140`). Both orders receive findings.
- `orderedGroups` maps each server path to its `PrFile`; paths missing from
  `pr.files` are skipped, and `pr.files` missing from every group are appended to
  `core` so no file is dropped (`helpers.ts:4-25`).
- Finding counts come from `usePrReviews` data, not from `finding_lines`:
  - Group header `● N` is the number of files with a non-dismissed finding, shown
    only once a review exists (`DiffTab.tsx:95`, `helpers.ts:54-56`). Before any
    review a "not reviewed" line shows and no counter renders
    (`DiffTab.tsx:148-150`).
  - `FileCard` shows a dot next to the path, coloured by the top severity of the
    non-dismissed findings (`FileCard.tsx`, `findings.ts:36-43`).
  - `CodeLine` shows a severity-coloured left bar and a label on the line whose
    `RIGHT:<start_line>` key matches a finding, then the finding card under the
    line when comments are shown. Only the new-file side is anchored
    (`findings.ts:13-15`).
  - Findings whose line is not in the patch go to an end-of-file block
    (`FindingsOutsidePatch`), shown and hidden with the comments toggle.
- Finding cards are rendered through the `renderFinding` render-prop on
  `DiffFindingApi` (`findings.ts:5-9`). `DiffTab` supplies a `FindingCard`
  (`DiffTab.tsx:55-64`), so `components/diff-viewer` never imports from `app/`.
- The Show/Hide comments toggle starts shown when the PR has findings and hidden
  otherwise; once the user clicks it, their choice wins (`DiffTab.tsx:35`,
  `:50`). It appears when comments plus findings is above zero
  (`DiffTab.tsx:120`).
- `useRefreshReviewsOnRun` invalidates `["reviews", prId]` when the run-active
  flag flips to false, so counters and cards refresh even when the Agent runs
  tab is not mounted (`lib/hooks/reviews.ts:38-46`, used at `page.tsx:65`).
  Review mutations do not invalidate `["smart-diff", prId]`, since the UI reads
  only groups and paths from it.

### Jump target from the PR Brief

The [PR Brief](pr-brief.md) passes `DiffTab` a `target` (path, optional line). The
page keeps it only while Files changed stays open (`useDiffTarget`), so returning
to the tab later shows no mark.

- The target's group and file are open even when collapsed by default, and the
  file is outlined and receives focus. This works in both orders.
- The view scrolls once, to the line's row, or to the top of the file when there
  is no line or the diff does not show it. A file that only deletes is matched by
  old line numbers (`targetRowIndex`).
- In smart order the jump waits for a running smart-diff refetch, so files do not
  regroup after the scroll.
- A target that is not among the PR's files shows "File not in this PR's diff".

### The `--pr-header-h` CSS variable

`PrDetailHeader` measures its own height with a `ResizeObserver` and writes it
to `--pr-header-h` on its parent element (`PrDetailHeader.tsx:39-47`).
`DiffGroup` sticky headers use `top: var(--pr-header-h, 0px)`
(`DiffGroup.tsx:21`), so they stick just below the PR header, which is itself
`position: sticky; top: 0` (`PrDetailHeader/styles.ts:4-7`). Anything new that is sticky under the PR header must use the same
variable instead of a hard-coded offset. The `0px` fallback applies when the
header is not mounted. Jump targets use it too: their scroll margin is the header
height plus 48px for the group header (`targetScrollMargin`).
