---
name: onion-architecture
description: Use when adding, moving or reviewing backend code in server/ (DevDigest Fastify API) or reviewer-core/ and deciding where a route, service, repository, DB query, adapter or external call (git, GitHub, LLM, embedder, code index, secrets) lives, or when a route handler is about to call container.db or an adapter directly. Not for Fastify, Drizzle or Postgres API details (fastify-best-practices, drizzle-orm-patterns, postgresql-table-design).
---

# Onion architecture — server/ layers

Dependencies point inward. A route knows its service, a service knows ports and its repository, and only the edge (adapters, repositories, the container) knows SDKs and SQL. Paths are from `server/`.

```
routes.ts ──▶ service.ts ──▶ repository.ts ──▶ db (drizzle)
   (HTTP)       (use case)  └──▶ ports in @devdigest/shared ◀── src/adapters/<kind>/ (git, github, llm, …)
                    └──▶ domain: reviewer-core, module helpers.ts (pure)
platform/container.ts — composition root: the only place that binds a port to its adapter
```

The layers below are the rule, not the nearest existing file. `pulls/`, `polling/`, `settings/` and `workspace/` routes query `container.db` and call adapters inline; `repo-intel/service.ts` and `reviews/diff-loader.ts` import pure parsers from `src/adapters/`. That is legacy: don't copy it into new code, and don't refactor it inside a change about something else.

## Layers

| Layer | Files | Does | Must not |
|---|---|---|---|
| Route | `modules/<name>/routes.ts` | zod schemas for params/body/response, `getContext(container, req)`, one call to the service, throw `AppError` subclasses | import `drizzle-orm`, `db/schema`, `src/adapters/**`; touch `container.db`, `container.git`, `container.github()`, `container.llm()`, `container.secrets` |
| Service | `modules/<name>/service.ts` (+ `run-executor.ts`) | use-case logic; built as `new XService(app.container)`; gets adapters as port types via the container | import `fastify`, `drizzle-orm`, `src/adapters/**` |
| Repository | `modules/<name>/repository.ts` | every SQL query for the module; takes `Db`, returns rows | import `fastify`, the container, adapters, other modules' services |
| Domain | `reviewer-core/src/**`, `modules/<name>/helpers.ts`, `constants.ts` | pure functions and types | any I/O (DB, network, fs, process) |
| Port | `src/vendor/shared/adapters.ts` | interface for an external capability | concrete classes |
| Adapter | `src/adapters/<kind>/` | implements a port with an SDK/CLI; mock in `src/adapters/mocks.ts` | import `modules/**` |
| Composition root | `platform/container.ts` | construct adapters lazily, apply `ContainerOverrides` for tests | business logic |

## Adding a capability

1. New external call → add a method to the port in `src/vendor/shared/adapters.ts` (then copy shared to client, see root AGENTS.md), implement it in `src/adapters/<kind>/`, add it to the mock in `src/adapters/mocks.ts`.
2. New query → a method on the module's repository.
3. Orchestration → a service method that calls the repository and `this.container.<adapter>`.
4. Route → validate, `getContext`, call the service method, return its result.
5. Tests go in `test/` (never colocated): `test/<module>-<topic>.test.ts` for the service with mock adapters (hermetic), `test/<module>-<topic>.it.test.ts` for the repository against Postgres.

## Review checklist (violations to report)

- A new or changed handler in `routes.ts` that queries `container.db` or calls an adapter instead of a service.
- `drizzle-orm` or `db/schema` imported outside `repository.ts`, `db/`, or legacy routes.
- A service or route importing from `src/adapters/**` instead of using the port via the container.
- An SDK (`simple-git`, `octokit`, `openai`, `@anthropic-ai/sdk`) imported outside `src/adapters/`.
- A port method added without its mock in `src/adapters/mocks.ts`.
- I/O inside `reviewer-core/` or a module's `helpers.ts`.
- Secrets read from env or config instead of `container.secrets`.
