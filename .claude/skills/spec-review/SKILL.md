---
name: spec-review
description: Use when checking or changing a DevDigest SDD spec (`SPEC-NN-<slug>.md`) — spec-creator's self-check before returning a draft, the main session before setting `Status: approved`, implementation-planner's entry gate, critic in plan mode on a spec, or any edit to a spec that is already approved.
---

# Spec review — the gate every spec passes

One checklist and one set of change rules, shared by everyone who writes,
approves or plans from a spec. The template, EARS patterns and clarification
categories live in `.claude/agents/spec-creator.md`; this file decides whether
a spec built from them is ready.

## Who runs it

| Who | When | On failure |
|---|---|---|
| spec-creator | Step 6, before returning a draft | fixes the draft or marks `[NEEDS CLARIFICATION]` |
| critic (`plan` mode) | on the draft, before approval | findings → spec-creator |
| main session | before setting `Status: approved` | does not approve; back to spec-creator |
| implementation-planner | Step 0 entry gate | returns `Spec gap`, does not plan |

## Checklist

A spec passes only when every item holds. Cite the failing `AC-n` or section.

1. **One thing per AC.** Each `AC-n` describes one testable behaviour. Two
   responses joined by "and" are two ACs.
2. **Trigger and response are clear.** Each AC states its trigger or state
   and the expected response in one EARS pattern, names the screen, route or
   field where the response is seen, and ends with
   `(observable: <automated test that proves it>)` — unit, integration,
   component or e2e. Only behaviour no test can see (layout, visual polish)
   may say `(observable: manual — <what a person checks>)`.
3. **No contradictions** between ACs, or between an AC and a non-goal.
4. **Behaviour, not implementation.** No file paths, layers, function names,
   table names or library calls. "Stored in `agent_runs.findings_count`" is a
   detail; "the count does not change after the run finishes" is behaviour.
5. **Non-goals are explicit**, one line each.
6. **No `[NEEDS CLARIFICATION]` left open** — in the body or in Open
   questions.

Coverage, checked with the list:

- Every user story ends with `→ AC-n[, AC-m]`, and each listed AC exists.
- Every edge case points to an AC, or says `accepted: no handling — <why>`.
- `### Traceability` at the end of the ACs has a row for every AC, and
  each AC traces to a story or an NFR (an orphan AC is scope creep).
- Every NFR is one measurable limit (number, unit, condition) with an
  `observable:` hint.
- When data crosses a package boundary, `Inputs and provenance` has a
  `### Contracts` subsection: fields, direction, required or optional,
  limits. Shapes only, no Zod or TypeScript.

## Markers

| Marker | Means | Allowed in an approved spec |
|---|---|---|
| `[NEEDS CLARIFICATION: <question>]` | an open point nobody decided; never a guess | no |
| `accepted: no handling — <why>` | an edge case the user chose not to handle | yes |
| `Proposal: <idea> — <why> (accept / reject)` | an optional UX idea | no: accepted → AC or goal, rejected → delete |

## Stable IDs and changes after approval

- `AC-n` numbers never change once written. A dropped criterion stays as
  `AC-n: removed — <why>`; a new one takes the next free number. Plans
  (`Covers: AC-n`) and plan-verifier's matrix point at these IDs.
- A removed AC only holds its number: the checklist, Traceability, the
  planner's coverage and plan-verifier's matrix skip it.
- An approved spec that needs a change:
  - wording or a missing detail, same behaviour → edit it, add a line to a
    `## Changelog` at the end (`<date> — AC-n — <what changed and why>`) and
    set `Status: draft` until the user approves again;
  - different behaviour → a new `SPEC-NN` with `Supersedes: <old path>`; the
    old spec is left as it is.
- An `implemented` spec is never edited; a change is a new spec.

## Common mistakes

| Mistake | Fix |
|---|---|
| "The system shall show the count and open the run on click" | two ACs |
| "WHEN the page loads, it shall be fast" | NFR with a number (`≤ 300 ms`), or `[NEEDS CLARIFICATION]` |
| Edge case with no AC and no `accepted` | add the AC, or ask the user and mark `accepted` |
| Renumbering ACs after deleting one | keep `AC-n: removed — <why>` |
| A guessed default ("probably the latest run") | `[NEEDS CLARIFICATION: …]` or a blocking question |
