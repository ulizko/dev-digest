# M6 — Blast Radius (server + client + mcp)

Status: accepted

## Goal

"Changed symbols" = the symbols **declared in the changed files** (as the
brief defines the map), not only the lines the diff touches.

Show, for a pull request, which code its changed symbols reach: the callers
(`file:line`), and the HTTP endpoints and cron jobs that depend on them. Three
consumers read one route:

- the **Blast radius** block on the PR page, Overview tab;
- the `get_blast_radius` tool in `devdigest-mcp` (replaces the lab 3 stub);
- nothing else computes it: no LLM, no re-parse on the request path.

## Data flow

```
pr_files (persisted by GET /pulls/:id)
  └─▶ GET /pulls/:id/blast
        BlastService.get
          ├─ repoIntel.getBlastRadius(repoId, changedFiles)   ← once; Postgres read when the index is full/partial
          ├─ repoIntel.getIndexState(repoId)                   ← lastIndexedSha for GitHub links (local tool: a
          │                                                       resync between the two reads is ignored)
          └─ toBlastRadius(result)  (pure, helpers.ts)
        response validated by BlastRadiusResponse (zod serializer)
  ├─▶ client: usePrBlast(prId) → <BlastRadius/> in OverviewTab
  └─▶ mcp: get_blast_radius → same route → compact text for the agent
```

## Contract — `server/src/vendor/shared/contracts/brief.ts`

`BlastRadius` stays as is (it is also part of `PrBrief`). The route returns an
extension of it:

```ts
export const BlastDegradedReason = z.enum([
  'flag_off', 'index_failed', 'index_partial', 'repo_too_large', 'no_data',
]);
export const BlastRadiusResponse = BlastRadius.extend({
  sha: z.string().min(1).nullable(),     // commit the caller line numbers refer to
  degraded: z.boolean(),
  reason: BlastDegradedReason.nullable(),
}).refine((b) => b.degraded === (b.reason !== null), 'reason is set exactly when degraded');
```

`DownstreamImpact` gains `file: z.string()` — the file that declares the
symbol, so two changed `save()` in different files stay two groups.

- `sha` = the index's `lastIndexedSha` when the index is `full`/`partial`
  (caller lines come from the indexed clone, not from the PR head, so this is
  what makes `file:line` open the right line). `null` on the best-effort
  fallback, whose lines come from an unknown clone state: callers then render
  as plain text, no link.
- `BlastDegradedReason` mirrors `DegradedReason` in `repo-intel/types.ts`; the
  facade's `reason` is assigned to it, so tsc flags any drift.
- Then `cp -R server/src/vendor/shared/. client/src/vendor/shared/`.

## Server

### `modules/blast/`

| File | Does |
|---|---|
| `routes.ts` | `GET /pulls/:id/blast`, `params: IdParams`, `response: { 200: BlastRadiusResponse }`, `getContext`, one service call |
| `service.ts` | `get(workspaceId, prId, log)`: PR + changed paths from the repository (404 for an unknown PR or one from another workspace), one `getBlastRadius`, `getIndexState` for `sha`, `toBlastRadius`, one log line |
| `repository.ts` | `getPull(workspaceId, prId)` → `{ repoId }`; `getChangedPaths(prId)` from `pr_files` |
| `helpers.ts` | `toBlastRadius(result, limit)` — the mapping below, pure |

Registered in `modules/index.ts` as `blast`.

### Mapping (`toBlastRadius`)

1. **Group** the flat `callers` by `(declFile, viaSymbol)`, keeping the facade
   order (rank desc) inside each group.
2. **Drop self-callers**: `caller.file === declFile`.
3. **Cap** each group at `MAX_CALLERS_PER_SYMBOL` (20) from
   `repo-intel/constants.ts`.
4. **Endpoints / crons** of a group = deduped union of
   `factsByFile[file].endpoints` / `.crons` over the group's caller files.
   No `factsByFile` (degraded path) → empty per group.
5. **Order** callers by `rank` desc, then `file`, `line`; groups by their
   highest caller `rank` desc, then `file`, `symbol` — deterministic, since
   `getResolvedCallers` has no `ORDER BY`.
6. **Summary** from numbers only:
   `"2 changed symbols, 14 callers, 3 endpoints, 1 cron"`, or
   `"5 changed symbols, no downstream callers found."`.
   Endpoints/crons are counted as the union across groups.
7. `downstream` holds only symbols that have callers; `changed_symbols` holds all.

Known ceiling (the hint prescribes it): endpoints/crons are those *in the
callers' files*. If one of seven routes in `pulls/routes.ts` calls the symbol,
all seven are listed. Attributing to the enclosing handler needs handler
symbols in `file_facts` — a later change.

### Log line

One `info` per request, so the log shows the ready index was read:
`blast radius read from repo-intel index` with `{ repoId, files, symbols,
callers, degraded, reason }`; when `degraded` it says `best-effort fallback`
instead. With a usable index (`full`/`partial`) the facade reads only
Postgres (symbols, references, file_rank, file_facts) — no AST, no import graph
rebuild. Without one it keeps the starter's ripgrep fallback (re-reads the
clone); that path is always `degraded` and the log says so.

### Facade fixes — `modules/repo-intel/service.ts`

Small changes in `getBlastRadius`, each needed by an acceptance item:

1. **Per-symbol cap.** The persistent path does
   `callers.slice(0, MAX_CALLERS_PER_SYMBOL)` over *all* symbols, so with two
   changed symbols the second loses its callers. Remove it; the cap moves to
   `toBlastRadius` (per symbol). No other consumer calls `getBlastRadius`.
2. **Partial index is degraded.** `status: 'partial'` currently returns
   `degraded: false`; return `degraded: true, reason: 'index_partial'` (data
   still served).
3. **Flag off says so, and costs nothing.** With `REPO_INTEL_ENABLED` off it
   now runs the ripgrep fallback and reports `no_data`; return empty data with
   `reason: 'flag_off'` right away (as `getRepoMap` does).
4. **Failed index says so.** The fallback reports `no_data` for a `failed`
   index too; report `index_failed` when the state row says `failed`.
5. **Keep the declaration file.** `getResolvedCallers` selects
   `references.decl_file`; `BlastCallerRow` gets `declFile` (the fallback sets
   it to the symbol's file).

### Not doing

- Depth-2 traversal (callers of callers). The hint asks for endpoints from the
  callers' own files; `BFS_DEPTH` stays used only by `getCriticalPaths`. Nothing
  in the route or the UI hard-codes a depth or a cap.
- LLM summary.

## Client

- **Hook** `usePrBlast(prId)` in `src/lib/hooks/blast.ts`, re-exported from
  `hooks/index.ts`; key `["pr-blast", prId]`.
- **Component** `pulls/[number]/_components/OverviewTab/_components/BlastRadius/`
  (`BlastRadius.tsx`, `index.ts`, `helpers.ts`, `styles.ts`, `BlastRadius.test.tsx`).
  `OverviewTab` gets `prId`, `repoId`, `repoFullName` from the page.
- **Layout** — the tree from the first screenshot:
  - header `BLAST RADIUS`;
  - stats row: symbols · callers · endpoints · crons (counted from the response);
  - one row per downstream symbol, `name()` + `N callers`, collapsible
    (native `<details>`, open by default), in server order (= rank);
  - under it, callers as `file:line` links → `githubBlobUrl(repoFullName, sha, file, line)`
    in a new tab, caller symbol dimmed on the right;
  - then endpoint chips (globe) and, separately, cron chips (clock, amber).
- **States**
  - loading → Skeleton; error → ErrorState with retry;
  - no downstream → `noDownstream` text with the changed-symbol count;
  - `degraded` → a warning badge with the reason text (`reason.<code>`) and a
    **Re-index** button (`useResyncRepoIntel(repoId)` → `POST /repos/:id/resync`),
    shown together with whatever data came back. No button for `flag_off`
    (re-indexing cannot help).
- **Strings** only from `messages/en/blast.json` (existing keys + `title`,
  `reason.*`, `degraded`, `resync`, `error`).

### Not doing (P3, later if wanted)

- Graph view and the Tree / Graph switch.
- "Prior PRs touching these files" (needs GitHub history data the starter lacks).

## MCP — `mcp/src/server.ts`

Replace the stub:

- args `{ repo, pr }` (existing `repoArg`, `prArg`);
- `findRepo` → `findPull` (its error already names the known PRs) → `getPull`
  (refreshes `pr_files`, as `run_agent_on_pr` does, so a PR never opened in the
  UI is not reported as "nothing changed") → `api.getBlast(pull.id)`;
- returns the route's map, compacted: `summary`, `degraded`, `reason?`,
  `symbols: [{ symbol, file, callers: ["file:line (caller)"], endpoints, crons }]`;
  no new computation; at most `MAX_SYMBOLS` (25) groups, the rest counted in
  `omitted_symbols` (the route already caps 20 callers per symbol);
- description: when to call it (before reviewing or changing a PR, to see what
  its changed symbols reach), that it reads a precomputed index and runs no
  review or LLM;
- `annotations: { readOnlyHint: true, openWorldHint: true }`. `getPull` is the
  same `GET /pulls/:id` the PR page calls: it refreshes DevDigest's local copy
  of the PR, it changes nothing on GitHub or in the user's data.

## Tests

| Where | What |
|---|---|
| `server/test/blast-helpers.test.ts` | grouping by `(declFile, viaSymbol)` incl. two files with the same name, self-caller drop, per-symbol cap, endpoints/crons attribution, deterministic order, both summary forms, degraded passthrough |
| `server/test/repo-intel-blast.test.ts` | facade with a stubbed repository: partial → `index_partial`, no global cap, `declFile` kept, flag off → `flag_off` with no codeIndex call, failed → `index_failed` |
| `server/test/blast.it.test.ts` | route with `ContainerOverrides.repoIntel`: 200 body passes `BlastRadiusResponse`, `sha` null on fallback, 404 for unknown / other-workspace PR |
| `client/.../BlastRadius.test.tsx` | stats, `file:line` href with sha + `#L<line>`, plain text when `sha` is null, endpoint vs cron chips, empty text, degraded badge + Re-index click, no button for `flag_off` |
| `mcp/test/server.test.ts` | map returned, degraded reason passed through, symbol cap, unknown PR error |

Live check: a never-merge PR on `ulizko/dev-digest` that edits
`server/src/modules/_shared/context.ts` (`getContext`: 8 caller files in the
index, 7 of them with routes) → the block shows ≥ 2 callers and ≥ 1 endpoint,
a link opens the exact line, and `get_blast_radius` in Claude Code returns the
same map. Degraded state checked on `skills/introduction-to-github` (partial
index).

## Known ceilings, not fixed here

- **Renamed files**: `pr_files` keeps only the new path, so declarations under
  the old path are missed. Deleted files work (their symbols are still in the
  index, and their callers are exactly what breaks).
- **`pr_files` limits** (pre-existing): GitHub detail fetch stops at 100 files,
  and rows are replaced without a transaction.
- **Resync is not workspace-scoped** (pre-existing, like `/runs/:id/*`; fine
  for a single-user local tool).

## Decisions

- Ships in draft PR #5 (`homework-3`).
- Client block and MCP tool are built by subagents; server, review and commits by the head agent.

## Acceptance map

| Item | Covered by |
|---|---|
| P1 block, summary, callers `file:line`, endpoints | Client layout |
| P1 ≥ 2 callers + ≥ 1 endpoint on a shared-helper PR | Live check |
| P1 link opens that line | `sha` + `githubBlobUrl` |
| P1 empty text / incomplete-index badge with reason | Client states, facade fix 2 |
| P1 working `get_blast_radius` | MCP |
| P1 open PR with description + demo video | Delivery |
| P2 index read, no re-parse | Log line, persistent path |
| P2 contract validation | `response` schema |
| P2 mapping unit test | `blast-helpers.test.ts` |
| P2 no LLM | — none called |
| P2 decl file not among its callers | Mapping step 2 (`fromPath === declFile`) |
| P2 limits from `constants.ts` | `MAX_CALLERS_PER_SYMBOL` in helpers; nothing in the component |
| P2 degraded + reason reach the UI | Contract + badge |
| P2 MCP tool per lab rules | MCP |
| P2 PR says which subagent did what | Delivery |
| P3 collapsible tree, crons apart, rank order, resync button, `blast.json` | Client |
| P3 graph, prior PRs | Not doing |

## Delivery

One commit per step, each with its own approval:

1. Contract + facade fixes + `modules/blast` + server tests (head agent).
2. Client block + test (delegated to a subagent with this spec as the brief).
3. MCP tool + tests (delegated to a subagent).
4. Never-merge test PR, live check, demo video, PR description listing which
   subagent did what; review panel: Codex reviewer + critic.
