# client/ — @devdigest/web

Stack, UI route map, API base → read `README.md` when you need them.

## Commands (run in `client/`)
- `pnpm dev` — Next dev server on :3000
- `pnpm test` — vitest + jsdom, fetch mocked, no API needed
- `pnpm typecheck` — `tsc --noEmit`
- `pnpm build` — Next production build; catches runtime imports from
  `@devdigest/shared` that tsc and vitest miss

## Layout
src/app/**/page.tsx thin routes · `_components/<Name>/` colocated feature UI ·
src/components shared chrome (app-shell, diff-viewer) · src/lib/api.ts the only
fetch layer · src/lib/hooks TanStack Query hooks · src/vendor/ui `@devdigest/ui` ·
src/vendor/shared contracts · messages/en/*.json i18n strings

## Conventions
- Pages stay thin; feature logic lives in `_components/<Name>/` with its own `*.test.tsx`.
- Data access only through hooks in `src/lib/hooks` → `src/lib/api.ts`; no raw
  `fetch` in components.
- UI primitives come from `@devdigest/ui`; add missing ones there, not ad hoc.
- User-facing strings go through `next-intl` (`useTranslations`) with keys in
  `messages/en/<namespace>.json`. Tests wrap the tree in `IntlProvider` from
  `@/test/intl` (every namespace, as the app loads them), never a hand-picked
  `messages={{ ns: json }}`.
- API types come from `@devdigest/shared`, not hand-written interfaces.
- Import only types from `@devdigest/shared` (`import type`). A runtime value
  (e.g. `Severity.options`) breaks the Next build while tsc and vitest still
  pass; mirror values locally (see `INSIGHTS.md`). Check UI changes in the
  running app, not only in vitest.
- When UI work is delegated to a subagent, its brief must ask for a screenshot
  from the running app: vitest misses layout bugs such as overflowing rows.
- `@devdigest/ui` has no next-intl: a primitive that shows text takes it as a
  prop, and the caller translates it (e.g. `SeverityCount`'s `label`).

## Do not touch
- `src/vendor/shared` — a copy of `server/src/vendor/shared`; change it there and
  copy over (see root AGENTS.md).

## Read when
- Adding a route or page → read `README.md` (route map)
- Using or extending UI primitives → read `src/vendor/ui/README.md`
- Designing a feature → check `specs/`; deep dives → `docs/`
- Before starting work here → read `INSIGHTS.md`
- Adding sticky chrome under the PR header (`--pr-header-h`) → read `../docs/architecture/smart-diff.md`
- Real browser journeys → `../e2e/AGENTS.md`
