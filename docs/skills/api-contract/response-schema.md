---
name: response-schema
description: Flag any change to the shape of a response a client parses — a renamed, removed or retyped field, a field becoming nullable or optional, or a changed envelope.
---

# response-schema

Clients parse responses by field name and type. Compare the response shape
before and after the change, field by field, including nested objects and
array items.

## Flag
- A response field renamed or removed (`agent_count` → `agents`).
- A field's type changed: number → string, object → array, scalar → object.
- A field that was always present becoming optional, or non-null becoming
  `null`able — clients that read it without a check now crash.
- A changed envelope: a list returned bare instead of `{ items }`, or the
  other way round.
- A changed enum value or date format in a response.
- A response schema (Zod, OpenAPI, TS type) that no longer matches what the
  handler actually returns.

Say which field changed, from what to what, and which client code reads it.

## Do not flag
- A new field added to a response object.
- A field that was optional or nullable becoming always present.

## Good / bad

Bad — the field is renamed in place, clients reading `agent_count` get
`undefined`:

```ts
- export const SkillListItem = Skill.extend({ agent_count: z.number().int() });
+ export const SkillListItem = Skill.extend({ agents: z.number().int() });
```

Good — the new field is added next to the old one; the old one is removed only
in the next major version:

```ts
  export const SkillListItem = Skill.extend({
    agent_count: z.number().int(), // deprecated, use `agents`
    agents: z.number().int(),
  });
```
