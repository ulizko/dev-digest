# `@devdigest/web` — the studio (Next.js 15)

The DevDigest UI: import repos, browse pull requests, run and read AI reviews,
and author agents. App Router + React Server/Client components, data via
**TanStack Query** hooks over the Fastify API. (This is the starter surface;
later milestones add the Skills, Memory, Eval, multi-agent, CI, and
dashboard screens.)

- **Stack:** Next.js 15 (App Router), React 19, TanStack Query, `next-intl`
  (messages in `messages/<locale>/*.json`), `recharts`, `mermaid`,
  `react-markdown`. UI primitives are vendored under `src/vendor/ui`
  (`@devdigest/ui`) and shared Zod contracts under `src/vendor/shared`
  (`@devdigest/shared`).
- **API base:** `NEXT_PUBLIC_API_BASE` (default `http://localhost:3001`), used by
  `src/lib/api.ts`. Every data hook lives in `src/lib/hooks/*`.
- **Run:** `pnpm dev` (`:3000`). **Test:** `pnpm test` (vitest + jsdom, fetch
  mocked — no API needed). **Typecheck:** `pnpm typecheck`.

## UI route map

Routes (`src/app/**/page.tsx`) and the API surface each leans on (via
`src/lib/hooks/*` → `src/lib/api.ts`):

```mermaid
flowchart TD
  ROOT["/"] -->|"useRepos → GET /repos"| PULLS["/repos/:repoId/pulls<br/>PR list"]
  ONB["/onboarding<br/>add repo"] -->|"POST /repos"| API[("Fastify API")]
  PULLS --> PR["/pulls/:number<br/>review detail<br/>(overview · diff · findings)"]
  CONV["/repos/:repoId/conventions<br/>extracted conventions · accept / edit / reject"]
  CTX["/repos/:repoId/context<br/>Project Context · document list, preview, Refresh"]
  PERF["/agent-performance<br/>all agents: totals, sortable table, cost by agent and model"]

  AGENTS["/agents"] --> AGENT["/agents/:id<br/>editor (config · skills · context · stats)"]
  SKILLS["/skills<br/>skill cards · create / import drawer"] --> SKILL["/skills/:id<br/>config · context · preview · versioning (diff · restore)"]
  SETTINGS["/settings/:section<br/>API keys · models"]

  PULLS -->|"GET /repos/:id/pulls · /repos/:id/index-state"| API
  PR -->|"GET /pulls/:id · /reviews · /pulls/:id/comments<br/>POST /pulls/:id/review · /findings/:id/(accept|dismiss)"| API
  PR -->|"Overview: GET · POST /pulls/:id/brief"| API
  AGENTS -->|"/agents · /agents/:id · /agents/:id/skills"| API
  AGENT -->|"Context tab: GET · PUT /agents/:id/documents<br/>GET /repos/:id/context · /context/document"| API
  AGENT -->|"Stats tab: GET /agents/:id/stats"| API
  PERF -->|"GET /agents/performance"| API
  PERF -->|"View: same period, Stats tab"| AGENT
  SKILLS -->|"/skills · /skills/import(/preview)"| API
  SKILL -->|"/skills/:id · /skills/:id/versions · …/versions/:version/restore"| API
  SKILL -->|"Context tab: GET · PUT /skills/:id/documents<br/>GET /repos/:id/context · /context/document"| API
  CONV -->|"GET /repos/:id/conventions · POST …/extract<br/>PATCH · DELETE …/conventions/:conventionId"| API
  SETTINGS -->|"/settings · /providers"| API
  CTX -->|"GET /repos/:id/context · /context/document<br/>POST /repos/:id/resync · GET …/resync/:jobId"| API
```

The Overview tab of a PR is led by the PR Brief card (`OverviewTab/_components/PrBriefCard`):
the stored [brief](../server/README.md#pr-brief) with Generate or Refresh, and the Intent
and Blast radius blocks inside it, with or without a brief. While a brief and a scored
review exist, the verdict of the lowest-scored latest review per agent wraps the summary.
Its items
[jump into Files changed](../docs/architecture/smart-diff.md#jump-target-from-the-pr-brief).

On Project Context, Refresh starts a
[resync](../server/README.md#api-map-starter), polls it every 2 s and reloads the
documents once it is `updated`; after 120 s it reports the result as not confirmed.
If the list fails to load, also after a successful Refresh, the page shows an error
with Retry. The selected document shows "Used by N agents".

The Context tab (`?tab=context`) of the agent and skill editors
(`src/components/context-tab`) attaches and orders
[documents](../server/README.md#api-map-starter) for the repository selected in the
sidebar; every change saves at once, and attachment controls are disabled while a save or
a reload is in flight. A load error replaces the whole tab, even with cached data, so that stale
data can't overwrite the stored set. `AttachmentEditor` inside the tab does no loading
or saving of its own. The agent's tab also lists, read-only, the documents inherited from
its skills, each linking to that skill's Context tab; the token total and its warning
include them, the attached counter and the limit do not. A skill change refreshes the
agents' lists. The preview is shared with the Project Context page
(`src/components/document-preview`).

Cross-cutting chrome lives in `src/components/app-shell` (nav, breadcrumbs,
`g`-then-key shortcuts). Pages are thin; feature logic sits in colocated
`_components/<Name>/` folders, each with its own `*.test.tsx`.

## Testing

Component/interaction tests (`*.test.tsx`) run under vitest + jsdom with `fetch`
mocked, so they need neither the API nor a browser. The real browser journeys
(client + API + seeded DB) are covered by the deterministic agent-browser suite
in [`../e2e`](../e2e/README.md) and the `e2e-web.yml` workflow. See
[`../TESTING.md`](../TESTING.md).
