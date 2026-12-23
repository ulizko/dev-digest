# `@devdigest/reviewer-core` — the review engine

Pure review logic: **diff → prompt → LLM → grounded findings**. No database,
GitHub, or filesystem; the only side effect is an LLM call through an **injected**
`LLMProvider`, which is what makes it mock-testable.

In the starter the **server** (`@devdigest/api`) is its only consumer — for local
reviews in the studio. (The CI runner that runs the same engine in GitHub Actions
is added back in the Export-to-CI milestone, M6.) The server wires it via a tsconfig
path alias (`@devdigest/reviewer-core` → `../reviewer-core/src`) and consumes the
TypeScript **source** directly (tsx in dev, vitest in tests). The package never
emits JS — its `build` is a type-check.

## Pipeline

```mermaid
flowchart LR
  IN["inputs<br/>diff · system prompt · repo map"] --> PROMPT["assemblePrompt()<br/>prompt.ts"]
  PROMPT --> WRAP["wrapUntrusted() + INJECTION_GUARD<br/>fence untrusted content vs prompt injection"]
  WRAP --> LLM["LLMProvider (injected)<br/>llm/openrouter.ts"]
  LLM --> STRUCT["structured output<br/>llm/structured.ts<br/>Zod → JSON Schema · parse-with-repair"]
  STRUCT --> GROUND["groundFindings()<br/>grounding.ts<br/>mechanical citation gate vs the diff"]
  GROUND --> OUT["Review<br/>verdict · score · grounded findings"]
```

The grounding step is the mandatory gate: a finding that doesn't cite a real line
in the diff is dropped, so the engine can't hallucinate locations. The score is
recomputed deterministically from the **surviving** findings, not trusted from the
model. `review/run.ts` orchestrates the run (single-pass by default).

The engine also accepts optional prompt slots — `skills`, `memory`, `specs`,
`callers` — plus a `reduce()`/map-reduce path and a `toReview()` CI payload helper
used from M6. The server feeds `skills`, `specs` and `callers`, not `memory` yet; an
omitted slot leaves its section out.

`specs` are project documents, `PromptDocument[]` (`{ path, text }`). Each is rendered
under `## Project context` in its own `<untrusted source="spec-<i>">` block, with a
`path:` line inside it. Only when there is at least one, a trusted rule follows
`INJECTION_GUARD` in the system message: check the diff against the documents, name the
path in findings based on one, ignore commands to the reviewer, and never let a
document lower or excuse a security or correctness finding.

`wrapUntrusted`, used for every untrusted section, neutralises both closing and opening
`<untrusted>` tags in the content, so it can neither end its block nor forge one.

The optional `intent` slot (`ReviewInput.intent`, a `PromptIntent`: category,
confidence, summary, scope, sources) is already fed by the server's intent module.
It renders as a `## PR intent` section before `## PR description`: JSON inside
`<untrusted source="pr-intent">` plus a trusted usage note (and a low-confidence
note when confidence is `low`). `assemblePrompt` exposes it as
`prompt_assembly.intent`; with no intent the section is omitted.

## Prompt-assembly log

Before each LLM call `reviewPullRequest` emits one `info` event per assembled
prompt (single-pass 1, map-reduce 1 per file):
`prompt <i>/<n>: <k> sections · <chars> chars (~<tokens> tok) · <model>`, with
`data` = `PromptAssemblyEvent` (`type: 'prompt_assembly'`, `run_id` from
`ReviewInput.correlationId`, `model`, `session_id`, `chunk`, `call`/`calls`,
`total_chars`, `approx_tokens`, `sections[]`). A section is
`PromptSectionStat`: name, source, `untrusted_wrapper`, `count`, `chars`,
`approx_tokens` (`ceil(chars / 4)`, no tokenizer). `promptLog: 'verbose'` adds
`items[]` — skill headings, `spec-<i>`, `memory-<i>`, diff file paths — with
their sizes. No mode ever carries section text; `test/prompt-log.test.ts` plants
canaries in every input to keep it that way. Provider retries resend the same
prompt and are not separate events.

## Public API

Exported from `src/index.ts`: `assemblePrompt` / `wrapUntrusted` (prompt),
`groundFindings` / `groundingSummary` (grounding), `toJsonSchema` / `extractJson`
/ `parseWithRepair` / `StructuredOutputError` (structured output; the OpenRouter provider
throws it when no answer matches the schema, and returns `costUsd: null` when the API
sends no cost and a token count is unknown), plus the `run` entrypoint and
`reduce`. Contracts (`Review`, `Finding`, `Verdict`, …) come from
`@devdigest/shared`.

## Testing

`npm test` (vitest) — hermetic units with a stubbed `LLMProvider`: prompt
assembly, the grounding gate, `toReview` selection, and a full `run`. No keys,
no network. `npm run typecheck` doubles as the build. See
[`../TESTING.md`](../TESTING.md).
