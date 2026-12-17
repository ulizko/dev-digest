# M6 P3 — Blast radius graph and prior PRs

Status: accepted

Follows `M6-blast-radius.md` (done). Two independent parts, one commit each:
**A** the Graph view with a Tree / Graph switch, **B** "Prior PRs touching
these files". Both live inside the existing Blast radius block (screenshots 1–2).

## A. Graph view

### Data — endpoints per caller file

The graph draws `caller → endpoint` edges, but the contract only has endpoints
per symbol (the union over its callers). The index knows endpoints per *file*,
so an edge means "this endpoint is registered in the caller's file" — not that
the caller's code path reaches it (same ceiling as the tree, see
`M6-blast-radius.md`). The legend says so. Add them per caller:

```ts
export const BlastCaller = z.object({
  name: z.string(), file: z.string(), line: z.number().int(),
  endpoints: z.array(z.string()).optional(),
  crons: z.array(z.string()).optional(),
});
```

`toBlastRadius` fills both from `factsByFile[caller.file]` (empty arrays when
absent). Optional, so `PrBrief` and old payloads still parse. MCP output stays
as is.

### UI

- **Switch** `Tree | Graph` at the right of the stats row (screenshot), two
  buttons with `aria-pressed`, labels `view.tree` / `view.graph` (keys exist,
  values become `Tree` / `Graph`). Local `useState`, Tree by default. Hidden
  when there is nothing downstream.
- **Graph** — one SVG per downstream symbol, stacked, three columns:
  changed symbol → its callers (by caller name, deduped by `file + name`) →
  its endpoints and crons. Bezier edges `symbol → caller` and
  `caller → each of its endpoints/crons`.
  - Hand-written SVG, no new dependency: three fixed columns, nodes evenly
    spaced, height grows with the longest column.
  - At most `MAX_GRAPH_NODES` (8) nodes per column — callers and
    endpoints/crons alike; the rest collapse into one `+N more` node (with
    getContext's 40 endpoints the graph would be 1 400 px tall otherwise). Edges
    to hidden nodes go to `+N more`. The cap is a client display constant in the
    component's `constants.ts` — it is not a data limit; the tree still lists all.
  - Labels longer than 24 chars are cut with `…`; the full text is in `<title>`.
  - Caller nodes link to the line on GitHub (same `sha` rule as the tree).
  - Colours: changed symbol and endpoints blue-bordered, callers neutral, crons
    amber; legend under the graph (`graph.legend.*`: changed symbol · callers ·
    endpoints & crons in caller files).
  - The SVG is `role="group"` + `aria-label` = `graph.ariaLabel` (it holds links,
    so not `role="img"`). `graph.empty` stays
    unused: every `downstream` entry has callers, and the switch is hidden
    when there are none.
- **Layout** is a pure function in `helpers.ts`:
  `layoutGraph(entry, maxLeaves) → { width, height, nodes[], edges[] }`, unit-tested.

## B. Prior PRs touching these files

### Where the data comes from

The clone is shallow (`CLONE_DEPTH = 1`), so there is no local history; DevDigest
only knows the PRs it imported. Use GitHub:

1. Pick up to `HISTORY_MAX_FILES` (10) changed files: files that existed on the
   base (`deletions > 0`) first, then most churn (`additions + deletions`) — a
   brand-new file has no history, so it must not take a slot.
2. For each, the last `HISTORY_COMMITS_PER_FILE` (5) commits **on the PR's base
   branch** that touched it — `GET /repos/{o}/{r}/commits?sha=<base>&path=…&per_page=5`
   (the base repo, never a fork head).
3. Merge all `(sha, committed_at, path)` rows, sort by `committed_at` desc (sha
   as tie-break), keep `HISTORY_MAX_COMMITS` (20) unique shas, and for each ask
   which PR introduced it — `GET /repos/{o}/{r}/commits/{sha}/pulls`. For a
   commit on the base branch GitHub returns the merged PR that brought it in
   (merge commit, squash and rebase all land such commits); a direct push
   returns none. Keep merged PRs, drop the current one (same repo + number).
   On a fork GitHub also returns the parent repo's PRs, so each row carries
   `repo` (`base.repo.full_name`) and rows are keyed by `repo#number`.
4. One row per PR: `files_overlap` = the picked files whose commits led to it;
   newest `merged_at` first; at most `HISTORY_MAX_PRS` (5).

At most 30 GitHub calls, at most 4 in flight. Fetched only when the user opens
the section (below), so a page view costs nothing.
`ponytail:` no server cache and no rate-limit backoff beyond the adapter's
retry wrapper — add a `pr_history` cache keyed by head sha if the calls ever
hurt.

### Server

- **Port** (`vendor/shared/adapters.ts` → copied to client): two primitives on
  `GitHubClient`:
  - `listCommitsForPath(repo, ref, path, limit): Promise<{ sha, committed_at }[]>`;
  - `listPullsIntroducingCommit(repo, sha): Promise<{ repo, number, title, author, merged_at: string | null }[]>`.
  Implemented in `adapters/github/octokit.ts` (`repos.listCommits`,
  `repos.listPullRequestsAssociatedWithCommit`, same retry/timeout wrappers),
  and in `MockGitHubClient` (configurable maps).
- **Contract** `PriorPrs = z.object({ history: z.array(PrHistoryItem.omit({ notes: true }).extend({ merged_at: z.string().datetime(), repo: z.string() })) })`
  in `brief.ts` — `PrHistory` itself needs `notes`, which nothing honest can
  fill without a model.
- **Route** `GET /pulls/:id/history` in `modules/blast` (the block that shows it),
  `response: { 200: PriorPrs }`. `BlastService.history`: PR (404 rule as blast)
  → repo owner/name, PR number and base + changed files with churn (repository)
  → steps 1–4 (pure ranking/merge in `helpers.ts`, unit-tested) → `PriorPrs`.
- **No GitHub token** → the container's `ConfigError` ("GITHUB_TOKEN is not
  configured") propagates; the UI shows a hint instead of the list.
- Constants in `modules/blast/constants.ts`.

### UI

- Hook `usePrHistory(prId, headSha, enabled)` in `src/lib/hooks/blast.ts`, key
  `["pr-history", prId, headSha]`, `staleTime: 10 min`; `page.tsx` passes
  `pr.head_sha` down.
- A collapsed `<details>` **after** the blast body, rendered whatever the blast
  state is (empty, degraded or failed): `Prior PRs touching these files`, plus a
  count badge once loaded (screenshot). The query is enabled on the first open.
  Inside, per PR: `#number title` linking to the PR on GitHub (`githubPrUrl`),
  author, merged date, overlapping files in mono.
- Loading → skeleton rows; error → the server message in muted text (e.g. the
  missing-token hint) with a link to Settings → API keys; empty →
  `history.empty` ("No merged PRs among the last commits of these files") —
  worded as a sample, not as "never touched".
- Strings in `blast.json` (`history.*`).

## Not doing

- An MCP tool for history (no acceptance item asks for it).
- Graph pan/zoom, drag, or a layout library.

## Tests

| Where | What |
|---|---|
| `server/test/blast-helpers.test.ts` | per-caller `endpoints`/`crons` filled from `factsByFile` |
| `server/test/blast-history.test.ts` | ranking/merge: churn order + file cap, commits sorted by date across files then capped, direct push (no PR) skipped, unmerged and current PR dropped, `files_overlap`, newest first, PR cap |
| `server/test/blast.it.test.ts` | `GET /pulls/:id/history` with `MockGitHubClient`: valid `PriorPrs`, base branch passed as `ref`; 404 for another workspace's PR |
| `client/.../BlastRadius/helpers.test.ts` | `layoutGraph`: columns, dedupe of callers, `+N more` in both columns and edges to it, label cut |
| `client/.../BlastRadius.test.tsx` | switch (`aria-pressed`) to Graph renders nodes; prior PRs: not fetched until opened, count, PR link, token hint on error, shown when blast has no downstream |

Live: PR #6 graph (getContext → 10 callers → 8 + "+32 more") and prior PRs for
`context.ts` from the real GitHub API; screenshot from the running app.

## Delivery

1. A: contract field + helpers + client graph (client part by a subagent, brief
   requires a running-app screenshot per `client/AGENTS.md`).
2. B: port + adapter + mock + route + client section.
Each: Codex reviewer, ponytail-review, commit with approval, then push on ask.

## Decisions during implementation

- `repo` on each prior PR: the live check on this fork returned PRs of the
  upstream repo (`ai-agentic-engineering-neo/dev-digest#7`) next to fork PRs
  with clashing numbers. The link uses `repo`; the UI names the repo only when
  it is not the PR's own.
- Files that existed on the base go first: PR #6's only file had a single
  squashed-snapshot commit, and new files in other PRs would waste slots.

