/**
 * Skills linked to the Test Quality and API Contract reviewers by the seed.
 *
 * API Contract skills mirror `docs/skills/api-contract/*.md`; the Test Quality
 * skills exist only here (copied verbatim from the lab-2 experiment workspace).
 */
import type * as t from './schema.js';

export type SeedSkill = Pick<typeof t.skills.$inferInsert, 'name' | 'description' | 'type' | 'source' | 'body'>;

export const TEST_QUALITY_SKILLS: SeedSkill[] = [
  {
    name: 'edge-cases',
    description: `Use when a diff adds or changes a function that takes numbers, strings, collections or dates — flag boundary inputs the tests skip: zero, negative, empty, one element, maximum, exact limit, null or undefined.`,
    type: 'rubric',
    source: 'manual',
    body: `# Edge cases

For every new or changed function with parameters, derive the boundaries from its
own code (comparisons, \`min\`/\`max\`, slicing, division, parsing) and check that the
tests in the diff cover them:

- numbers: 0, negative, exactly at each \`<\`/\`<=\` limit and one past it, very large;
- strings and collections: empty, one element, at the max length;
- optional values: \`null\`/\`undefined\` where the type allows them;
- dates and time: day/month boundaries, time zones if the code formats them.

A boundary that the code explicitly handles (a comparison or clamp exists) but no
test exercises → WARNING. Cite the line with the comparison and the missing input.`,
  },
  {
    name: 'flaky-tests',
    description: `Use when a diff adds or changes tests that depend on time, randomness, network, timers, execution order or shared state — flag sources of nondeterminism that make the test pass or fail by chance.`,
    type: 'convention',
    source: 'manual',
    body: `# Flaky tests

Flag a test in the diff when its result can change between runs:

- reads the real clock (\`Date.now()\`, \`new Date()\`) or uses real \`setTimeout\`
  without fake timers → WARNING;
- uses \`Math.random\`, random UUIDs or unordered collections in assertions → WARNING;
- calls a real network service or depends on the machine's environment → WARNING;
- shares mutable state between tests (module-level variables, a DB row reused
  across tests) or depends on test order → WARNING;
- waits with a fixed sleep instead of awaiting a condition → SUGGESTION.

Say which line introduces the nondeterminism and how to pin it (fake timers, a
seeded value, an injected clock, per-test setup).`,
  },
  {
    name: 'over-mocking',
    description: `Use when a test in the diff replaces collaborators with mocks or stubs — flag tests that mock the unit under test, assert only on their own mock setup, or would still pass with the real implementation deleted.`,
    type: 'convention',
    source: 'imported_file',
    body: `# Over-mocking

For every test in the diff that uses \`vi.mock\`, \`vi.fn\`, \`jest.mock\`, stubs or fakes:

1. **Mocking the unit under test.** If the function or module the test is named
   after is itself mocked, the test checks the mock, not the code. WARNING.
2. **Asserting the setup.** A test whose only assertions are that a mock was
   called with the arguments the test itself passed in proves nothing about the
   behaviour. WARNING.
3. **Deletion check.** Ask: would this test still pass if the real implementation
   were replaced by \`return undefined\`? If yes, flag it. WARNING.
4. **Mocking what is cheap to run.** Pure functions, value objects and in-memory
   helpers should run for real; mocking them hides bugs. SUGGESTION.

Cite the test line that holds the mock and say which real behaviour goes unchecked.
Do not flag mocks of real I/O boundaries (network, clock, filesystem, LLM) — those
are the right place for test doubles.`,
  },
  {
    name: 'uncovered-branches',
    description: `Use when a diff adds or changes a conditional (if/else, switch, ternary, early return, catch, ?? or ||) — flag every branch that no test in the diff exercises.`,
    type: 'rubric',
    source: 'manual',
    body: `# Uncovered branches

For each conditional the diff adds or changes, list its branches and look for a
test in the diff that drives execution down each one.

- An \`if\` without a test for the false side, an \`else\` with no test, an early
  \`return\`/\`throw\` no test reaches, a \`catch\` no test triggers, a \`switch\` case or
  \`default\` no test hits → WARNING, one finding per uncovered branch.
- Name the input that would take the uncovered branch, so the fix is obvious.
- A happy-path-only test for code with branches is the classic case: the test
  passes, the branch silently breaks later.`,
  },
];

export const API_CONTRACT_SKILLS: SeedSkill[] = [
  {
    name: 'breaking-change',
    description: `Flag every change that removes or alters part of the public API contract an existing client already relies on — a route, a method, a parameter, a field or a status code.`,
    type: 'rubric',
    source: 'manual',
    body: `# breaking-change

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

\`\`\`ts
- app.post('/blog/add-comment', addComment);
+ app.post('/comments', addComment);
\`\`\`

Good — the new path is added, the old one stays as an alias until it is
deprecated (see \`deprecation-policy\`):

\`\`\`ts
  app.post('/comments', addComment);
  app.post('/blog/add-comment', addComment); // deprecated, removed in v3
\`\`\``,
  },
  {
    name: 'response-schema',
    description: `Flag any change to the shape of a response a client parses — a renamed, removed or retyped field, a field becoming nullable or optional, or a changed envelope.`,
    type: 'rubric',
    source: 'manual',
    body: `# response-schema

Clients parse responses by field name and type. Compare the response shape
before and after the change, field by field, including nested objects and
array items.

## Flag
- A response field renamed or removed (\`agent_count\` → \`agents\`).
- A field's type changed: number → string, object → array, scalar → object.
- A field that was always present becoming optional, or non-null becoming
  \`null\`able — clients that read it without a check now crash.
- A changed envelope: a list returned bare instead of \`{ items }\`, or the
  other way round.
- A changed enum value or date format in a response.
- A response schema (Zod, OpenAPI, TS type) that no longer matches what the
  handler actually returns.

Say which field changed, from what to what, and which client code reads it.

## Do not flag
- A new field added to a response object.
- A field that was optional or nullable becoming always present.

## Good / bad

Bad — the field is renamed in place, clients reading \`agent_count\` get
\`undefined\`:

\`\`\`ts
- export const SkillListItem = Skill.extend({ agent_count: z.number().int() });
+ export const SkillListItem = Skill.extend({ agents: z.number().int() });
\`\`\`

Good — the new field is added next to the old one; the old one is removed only
in the next major version:

\`\`\`ts
  export const SkillListItem = Skill.extend({
    agent_count: z.number().int(), // deprecated, use \`agents\`
    agents: z.number().int(),
  });
\`\`\``,
  },
  {
    name: 'semver-discipline',
    description: `Flag a breaking API change that ships without a major version bump, and a version bump that does not match what the change does.`,
    type: 'convention',
    source: 'manual',
    body: `# semver-discipline

The version tells a client whether it is safe to upgrade. Match the change to
the bump:

| Change | Bump |
|---|---|
| Breaking: removed or renamed route or field, retyped field, new required input, changed status code | major |
| Additive: new route, new optional input, new response field | minor |
| Fix with no contract change | patch |

## Flag
- A breaking change (see \`breaking-change\`, \`response-schema\`) with no major
  bump of the API version: the \`version\` in \`package.json\`, a \`/v1\` path
  prefix, a version header, or the API changelog — whichever the repo uses.
- A major bump for a change that breaks nothing, or a minor/patch bump for one
  that does.
- A breaking change with no changelog or release-note entry telling clients
  what to change.

If the repo has no versioning at all, flag the breaking change once and
suggest where the version should live; do not invent one per finding.

## Good / bad

Bad — a field is removed and the version goes up as a patch:

\`\`\`diff
- "version": "2.3.1",
+ "version": "2.3.2",
\`\`\`

Good — the same change ships as a major, with the migration noted:

\`\`\`diff
- "version": "2.3.1",
+ "version": "3.0.0",
\`\`\`

\`\`\`md
## 3.0.0
- BREAKING: \`GET /skills\` no longer returns \`agent_count\`; read \`agents\`.
\`\`\``,
  },
  {
    name: 'deprecation-policy',
    description: `Flag any public route, field or parameter removed without first being marked deprecated, and require a marker, a replacement and a removal date instead of a silent delete.`,
    type: 'convention',
    source: 'imported_file',
    body: `# deprecation-policy

Removing part of a contract is a two-step change: first deprecate it in one
release, then remove it in a later major. Clients need time and a signal to
migrate.

## A proper deprecation has
- A marker clients and tools can see: \`Deprecation\` and \`Sunset\` response
  headers, \`deprecated: true\` in the OpenAPI/Zod description, a \`@deprecated\`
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

\`\`\`ts
- app.get('/blog/comments', listComments);
+ app.get('/comments/blog/:blogId', listComments);
\`\`\`

Good — the old route keeps working and tells clients where to go:

\`\`\`ts
app.get('/comments/blog/:blogId', listComments);
app.get('/blog/comments', async (req, reply) => {
  reply
    .header('Deprecation', 'true')
    .header('Sunset', 'Wed, 31 Mar 2027 00:00:00 GMT')
    .header('Link', '</comments/blog/:blogId>; rel="successor-version"');
  return listComments(req, reply);
});
\`\`\``,
  },
];
