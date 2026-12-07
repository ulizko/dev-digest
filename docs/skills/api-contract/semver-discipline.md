---
name: semver-discipline
description: Flag a breaking API change that ships without a major version bump, and a version bump that does not match what the change does.
---

# semver-discipline

The version tells a client whether it is safe to upgrade. Match the change to
the bump:

| Change | Bump |
|---|---|
| Breaking: removed or renamed route or field, retyped field, new required input, changed status code | major |
| Additive: new route, new optional input, new response field | minor |
| Fix with no contract change | patch |

## Flag
- A breaking change (see `breaking-change`, `response-schema`) with no major
  bump of the API version: the `version` in `package.json`, a `/v1` path
  prefix, a version header, or the API changelog — whichever the repo uses.
- A major bump for a change that breaks nothing, or a minor/patch bump for one
  that does.
- A breaking change with no changelog or release-note entry telling clients
  what to change.

If the repo has no versioning at all, flag the breaking change once and
suggest where the version should live; do not invent one per finding.

## Good / bad

Bad — a field is removed and the version goes up as a patch:

```diff
- "version": "2.3.1",
+ "version": "2.3.2",
```

Good — the same change ships as a major, with the migration noted:

```diff
- "version": "2.3.1",
+ "version": "3.0.0",
```

```md
## 3.0.0
- BREAKING: `GET /skills` no longer returns `agent_count`; read `agents`.
```
