---
name: breaking-change
description: Flag every change that removes or alters part of the public API contract an existing client already relies on — a route, a method, a parameter, a field or a status code.
---

# breaking-change

The public contract is every route (method + path), its params, query, request
body, response body, status codes and error shape. A change breaks it when a
client that worked before the change fails or misbehaves after it.

## Flag
- A route removed, renamed or moved to another path or method.
- A path param, query param or body field renamed or removed.
- A request field that was optional becoming required, or a new required field.
- A narrower accepted input: tighter enum, shorter max length, stricter format.
- A changed success status code (200 → 201, 200 → 204) or error shape.
- A shared contract (Zod schema, exported type) changed in a way clients see.

For each one, name the route, what an old client sends or expects, and what it
gets now.

## Do not flag
- Additions: a new route, a new optional request field, a new response field.
- Internal code a client cannot observe (repositories, helpers, private modules).

## Good / bad

Bad — the old path disappears, existing clients get 404:

```ts
- app.post('/blog/add-comment', addComment);
+ app.post('/comments', addComment);
```

Good — the new path is added, the old one stays as an alias until it is
deprecated (see `deprecation-policy`):

```ts
  app.post('/comments', addComment);
  app.post('/blog/add-comment', addComment); // deprecated, removed in v3
```
