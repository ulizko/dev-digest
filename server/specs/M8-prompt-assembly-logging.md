# M8 — Safe structured logging of prompt assembly

Status: done

## Goal
Every prompt the review engine assembles is logged with its sections, where
each came from, how big, which model, and ids that tie the line to the run
and the HTTP request — without any section text. A local-only verbose mode
adds a per-item breakdown (names, paths, indexes).

## Acceptance criteria
- [x] One event per assembled prompt: single-pass 1, map-reduce 1 per file
  (`run.ts` loop). Provider retries re-send that prompt with a correction turn
  (`openrouter.ts:68`) and are not separate events; real usage stays in the
  existing `tokens in→out` line.
- [x] Event `msg` (the only part the persisted trace log keeps,
  `run-logger.ts:95`): `prompt <i>/<n>: <k> sections · <chars> chars
  (~<tokens> tok) · <model>`. Event `data` (SSE + pino): `{ type:
  'prompt_assembly', run_id, model, session_id, chunk, call, calls,
  total_chars, approx_tokens, sections[] }`; a section is `{ section, source,
  untrusted_wrapper, count, chars, approx_tokens }`, in prompt order, absent
  sections omitted.
- [x] Correlation: `run_id` comes from the server (`ReviewInput.correlationId`);
  pino lines also carry `runIds`, `prId`, `agent` and the request `reqId`
  from the run's `RunLogger`. `session_id` is the OpenRouter session
  (`owner/name#n:agent`, shared by reruns; sent only to OpenRouter) — labelled
  as the provider session, not a unique id.
- [x] `untrusted_wrapper` is mechanical: true when the section is wrapped by
  `wrapUntrusted` in the prompt (intent, pr_description, repo_map, specs,
  callers, diff), false otherwise (system, task, skills, memory).
- [x] `chars` = length of the rendered section (header + wrapper);
  `total_chars` = system + user length; sections sum to it plus the `\n\n`
  separators between user sections (test asserts this, so a new section
  without a stat fails). `approx_tokens = ceil(chars / 4)`; no tokenizer.
- [x] No section text in either mode. reviewer-core canary: unique strings
  planted in every input (system, task, PR description, intent, skills,
  memory, specs, repo map, callers, diff) never appear in any emitted `msg`
  or JSON-serialised `data`. Server canary (`reviews.it.test.ts`, inputs the
  executor really passes: system prompt, PR title/body, skill body, diff):
  absent from the SSE buffer (`runBus.buffer` msg + data), the persisted
  trace log, and pino lines captured with an explicit logger (the test level
  is `silent`, so the it-test passes its own capture, as `intent.it.test.ts`
  does).
- [x] Verbose (`PROMPT_LOG_VERBOSE=true`) adds `items[]` = `{ label, chars }`:
  skill heading (`### <name>`), spec index (`spec-0`), memory index, and diff
  file paths (parsed in one pass from each prompt's diff text in `run.ts`; `count` = number of paths). Labels are names, paths
  and indexes — never text; summary mode has no `items`.
- [x] Verbose is local-only and fails fast at config load:
  `PROMPT_LOG_VERBOSE=true` with `NODE_ENV=production` or a non-loopback
  `API_HOST` (not `127.0.0.1` / `::1` / `localhost`) throws; values other than
  `true` / `false` / empty throw.
- [x] Prompt text and the trace's `prompt_assembly` are unchanged.

## Scope
- In: reviewer-core stats + event; server config flag + wiring; docs.
- Non-goals: intent-classifier and conventions prompts (intent already logs
  sources + counts); a tokenizer; previews or hashes of content; client UI
  (the Live Log shows `msg` only); `PromptAssembly` or the shared `RunEvent`
  contract (`data` stays `z.unknown()`; the payload type is exported from
  reviewer-core with a `type` discriminator).

## Design
- reviewer-core `prompt.ts`: `assemblePrompt` also returns `sections`,
  computed while it builds each section; skills/specs/memory items only when
  asked (`verbose`). Types exported from `src/index.ts`.
- reviewer-core `review/run.ts`: `ReviewInput` gains `correlationId?` and
  `promptLog?: 'summary' | 'verbose'`; before each `completeStructured` it
  emits the `info` event; in verbose it adds diff items from
  `input.diff.files` (chunk's file in map-reduce, all files in single-pass).
- server `config.ts`: `PROMPT_LOG_VERBOSE` → `AppConfig.promptLogVerbose`.
  `run-executor.ts`: passes `correlationId: runId` and `promptLog`.
  `.env.example` + `server/README.md` env table.

## Steps
1. reviewer-core: stats, input fields, event; `test/prompt-log.test.ts`
   (order, omitted sections, sum with separators, `untrusted_wrapper`, verbose
   items incl. diff paths, map-reduce `call/calls`, canary). Verify:
   `./scripts/verify.sh reviewer-core server`.
2. server: config flag + fail-fast cases in `test/local-only.test.ts`
   "config"; executor wiring; `reviews.it.test.ts`: one `prompt` event per
   assembled prompt with `run_id` = runId and model, plus the server canary.
   Verify: `./scripts/verify.sh server --it`.
3. Docs: `reviewer-core/README.md` (event), `server/README.md` +
   `.env.example` (flag), `docs/architecture/review-workflow.md` (one line).

## Risks
- Verbose labels expose skill names and repo file paths in local logs —
  both already shown in the UI; accepted, never text.
- Event volume in map-reduce: one line per file, like the existing
  `map: reviewing <file>` line.

## Decisions to confirm
- Token count is `chars / 4`, not a tokenizer.
- Verbose adds names/paths/indexes only — no content previews even locally.
- Local-only = `NODE_ENV≠production` and loopback `API_HOST`, enforced by a
  startup error rather than silently ignoring the flag.
