---
name: ui-architecture
description: Use when adding, moving or reviewing files in client/ (DevDigest Next.js App Router) and deciding where a page, component, hook, helper, constant, style, i18n string or test belongs, how to name it, or when to promote a colocated component to shared. Not for React patterns (react-best-practices), Next mechanics (next-best-practices) or test style (react-testing-library).
---

# UI architecture — what goes where in client/

Colocate by default; promote a file only when a second consumer exists. Paths are from `client/`, alias `@/` = `src/`.

The tables below are the rule, not the nearest existing file. Some code predates them (fat `pulls/page.tsx` and `pulls/[number]/page.tsx`, `PRRow` importing from `[number]/_components/`). New code follows the rule; legacy is fixed only in a change that is about it.

## Placement

| What | Where |
|---|---|
| Route | `src/app/<route>/page.tsx` — thin: renders one view from `_components/`, no logic |
| UI used by one route | `src/app/<route>/_components/<Name>/` |
| Sub-part of one component | `<Parent>/_components/<Child>/` (same folder shape) |
| UI used by 2+ routes, knows the domain | `src/components/<kebab-name>/<Name>.tsx` |
| Domain-free primitive (no data, no i18n) | `src/vendor/ui/primitives/<Name>.tsx`, exported from `src/vendor/ui/index.ts`; text comes in as props |
| TanStack Query hook | `src/lib/hooks/<domain>.ts`, re-exported by `src/lib/hooks/index.ts` |
| HTTP call | `src/lib/api.ts` — the only file that calls `fetch` |
| Component-private hook | `<Name>/hooks/use<Thing>.ts` + `hooks/index.ts` |
| App-wide pure util | `src/lib/<kebab-name>.ts` |
| API types | `import type` from `@devdigest/shared` — never hand-written, never a runtime value |
| User-facing string | `messages/en/<namespace>.json` (auto-loaded, no registration) via `useTranslations` |

## Component folder

```
_components/FindingsPanel/
  FindingsPanel.tsx        # PascalCase = component name
  index.ts                 # export { FindingsPanel } from "./FindingsPanel";
  FindingsPanel.test.tsx   # colocated test
  constants.ts helpers.ts styles.ts   # only when needed; styles.ts exports `s` of CSSProperties
  hooks/  _components/     # only when needed
```

- Folders: `_components/<PascalCase>/` under `app/`, `<kebab-case>/` under `src/components/`.
- Import a component through its folder (`./_components/FindingsPanel`), not its inner file.
- Tests sit next to the file: `<Name>.test.tsx`, `<util>.test.ts`. `src/test/` holds only setup + smoke.

## Promotion

1. One consumer → stay colocated, even if "it might be reused".
2. A second route needs it → move to `src/components/<kebab-name>/`, update both imports in the same change.
3. It has no domain types, no hooks, no i18n → it may go to `src/vendor/ui` instead.

## Review checklist (violations to report)

- Logic, hooks or data fetching inside `page.tsx`.
- `fetch(` outside `src/lib/api.ts`; a `useQuery` outside `src/lib/hooks` or a component hook.
- Value import from `@devdigest/shared` (breaks `next build` while tsc and vitest pass).
- Hard-coded user-facing text instead of a `messages/en` key; `next-intl` inside `src/vendor/ui`.
- One route's component imported from another route's `_components/` — promote it instead.
- A component in `src/components/` with a single consumer — move it back next to that consumer.
- New component or helper with logic but no colocated test.
