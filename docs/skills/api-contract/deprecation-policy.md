---
name: deprecation-policy
description: Flag any public route, field or parameter removed without first being marked deprecated, and require a marker, a replacement and a removal date instead of a silent delete.
---

# deprecation-policy

Removing part of a contract is a two-step change: first deprecate it in one
release, then remove it in a later major. Clients need time and a signal to
migrate.

## A proper deprecation has
- A marker clients and tools can see: `Deprecation` and `Sunset` response
  headers, `deprecated: true` in the OpenAPI/Zod description, a `@deprecated`
  JSDoc on exported types.
- A replacement named in the marker (the new route or field).
- A removal date or version.
- The old behaviour still working until that date.

## Flag
- A route, field or parameter deleted in the diff with no earlier deprecation
  visible in the code or changelog.
- A deprecation with no replacement or no removal date.
- A deprecated route that no longer behaves the same (it is a removal in
  disguise).

## Good / bad

Bad — the route is deleted in the same PR that adds its replacement:

```ts
- app.get('/blog/comments', listComments);
+ app.get('/comments/blog/:blogId', listComments);
```

Good — the old route keeps working and tells clients where to go:

```ts
app.get('/comments/blog/:blogId', listComments);
app.get('/blog/comments', async (req, reply) => {
  reply
    .header('Deprecation', 'true')
    .header('Sunset', 'Wed, 31 Mar 2027 00:00:00 GMT')
    .header('Link', '</comments/blog/:blogId>; rel="successor-version"');
  return listComments(req, reply);
});
```
