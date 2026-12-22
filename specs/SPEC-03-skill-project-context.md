# Spec: Project Context — skill documents inherited by agents
Spec ID: SPEC-03
Status: implemented
Supersedes: none

## Problem and user

A skill often relies on a project document: a rubric for API quality needs the
API spec. With SPEC-02 alone the user must attach that document to every agent
that uses the skill and keep those lists in step. The user needs to attach it
once, to the skill, and still see everything each agent will read.

This spec builds on SPEC-01 and SPEC-02 and uses their terms: document, document
path, type, current version, token estimate, attachment, unusable attachment,
review call and neutralising.

Terms added here:

- **Active skill of an agent**: a skill that is enabled and whose link to the
  agent is enabled; the skills that reach the agent's prompt today.
- **Inherited document**: a document attached to an active skill of an agent.
- **Effective documents of an agent**: its own attachments in their order, then
  the inherited documents skill by skill in the agent's skill order, each skill's
  in its attached order. A document path found more than once keeps only its
  first position.

How it extends SPEC-02: the ACs of SPEC-02 below apply to the agent's effective
documents, wherever they speak of its attachments. "Here" names the ACs of this
spec that add to them or test them with inherited documents.

| SPEC-02 | Applies to effective documents as | Here |
|---|---|---|
| AC-6, AC-7 | the token total and its warning cover all of them | AC-18 |
| AC-15, AC-19 | all usable ones are in every review call, in effective order | AC-13 |
| AC-20 | the block is absent only when none of them is usable | AC-13 |
| AC-21 | an unusable one is left out and the review goes on | AC-34 |
| AC-23, AC-24, AC-25 | the trace of a completed run covers all added ones | AC-13 |
| AC-35, AC-36 | an unusable one is recorded, with the skill if inherited | AC-34, AC-35 |
| AC-27 | an agent counts if the document is among them | AC-21 |

SPEC-02 AC-5 does not change: N counts the agent's own attachments only.

For an agent without inherited documents nothing changes.

## Goals / Non-goals

Goals:

- Attach, order and detach documents per skill and per repository.
- Give every agent the documents of its active skills.
- Show in the agent editor which documents are inherited and from which skill.

Non-goals:

- Automatic selection of documents by PR content; a separate feature.
- Excluding a single inherited document for one agent.
- Reordering inherited documents in the agent editor.
- The "Serializes as" box of the design; the prompt gets full text, not a list.
- Importing or exporting attachments together with a skill file.
- A limit on the number of effective documents of an agent.

## User stories

- US-1: As a user, I want to attach documents to a skill, so that the skill always comes with the documents it relies on. → AC-1, AC-2, AC-3, AC-4, AC-7, AC-8, AC-9, AC-10, AC-11, AC-12, AC-22, AC-23, AC-24, AC-25, AC-29, AC-30, AC-31
- US-2: As a user, I want to see how many tokens a skill's documents add, so that I know the cost of using the skill. → AC-5, AC-6
- US-3: As a user, I want agents to inherit the documents of their active skills, so that I attach each document once. → AC-13, AC-15, AC-34, AC-35
- US-4: As a user, I want to see inherited documents in the agent editor, so that I know everything a prompt will contain. → AC-17, AC-18, AC-20, AC-26
- US-5: As a user, I want "Used by N agents" to count inheriting agents, so that the number is true. → AC-21

## Acceptance criteria (EARS)

Skill editor, Context tab:

- AC-1: WHEN the user opens the Context tab of the skill editor, the system shall list under "Project context to use" the documents of the repository selected in the sidebar, attached documents first, each with a checkbox, file name, folder and type, and with a token estimate and Preview action unless AC-29 applies. (observable: client component test)
- AC-2: WHEN the user ticks or unticks a document in the skill's Context tab, the system shall save the changed attachments without a separate Save action, a newly ticked document taking the last position. (observable: client component test, plus a server integration test that reads the attachments back)
- AC-3: WHEN the user moves an attached document in the skill's Context tab by dragging or with its move up / move down controls, the system shall save the new order. (observable: client component test of both ways, plus a server integration test)
- AC-4: The system shall show an "N attached" counter for the selected repository in the skill's Context tab. (observable: client component test)
- AC-5: The system shall show in the skill's Context tab, as "≈ N tokens per prompt", the sum of the token estimates of the usable documents ticked at that moment, which is recalculated on every tick and untick. (observable: client component test that ticks and unticks documents without reopening the tab)
- AC-6: WHILE the total of AC-5 is above 20,000 tokens, the system shall show a warning next to it that does not block saving. (observable: client component test at 20,000 and 20,001 tokens)
- AC-7: IF an attachment of the skill is unusable, THEN the system shall show its row in the skill's Context tab with the reason and an available detach action. (observable: server integration test and client component test)
- AC-8: WHILE the skill has 20 attachments in the selected repository, the system shall disable the checkboxes of the other documents in the skill's Context tab and state the limit. (observable: client component test)
- AC-9: IF a save would leave the skill with more than 20 attachments in one repository, a duplicate path, a path that is not in document path form, or a newly added document that is unusable, THEN the system shall reject the save and keep the stored attachments unchanged. (observable: server integration test per case, including `docs/../specs/a.md` next to `specs/a.md`)
- AC-10: WHILE the documents or the attachments are not loaded, or a save is in progress, the system shall keep all attachment controls of the skill's Context tab unavailable. (observable: client component test with a delayed and a failed response)
- AC-11: IF a save fails, THEN the system shall show the last stored attachments in the skill's Context tab together with an error notification. (observable: client component test)
- AC-12: WHEN attachments of a skill change, the system shall leave the version number and version history of the skill and of its agents unchanged. (observable: server integration test)

Review run:

- AC-13: WHEN a review run of an agent starts, the system shall add to the prompt the agent's usable effective documents for the PR's repository, in effective order. (observable: server integration test of the prompt and of "Specs read" in the trace, with own documents and two skills; a document that is own and inherited, and one inherited from two skills, each present once at its first position; only inherited documents, where the block is present; and no documents or only unusable ones, where the block is absent)
- AC-14: removed — a duplicate of AC-13 with the "effective documents" term; its case is tested in AC-13.
- AC-15: WHILE a skill is disabled or its link to the agent is disabled, the skill shall contribute no documents to that agent's runs. (observable: server integration test of both cases, and of a document that still comes from the agent or another skill)
- AC-16: removed — a duplicate of SPEC-02 AC-21, which applies to effective documents; its case is tested in AC-34.
- AC-32: removed — a duplicate of SPEC-02 AC-20, which applies to effective documents; its cases are tested in AC-13.
- AC-33: removed — a duplicate of SPEC-02 AC-23, which applies to effective documents; its cases are tested in AC-13.
- AC-34: WHEN a run that skipped an inherited document completes, the system shall list it among the skipped documents of its trace with path, reason and skill name. (observable: server integration test that the run completes, that its prompt holds the other effective documents and the skill's own text, and that the trace has the record; plus a client component test)
- AC-35: WHEN a run skips an inherited document, the system shall write to the run's Log tab a message marked as a warning whose text holds the path, the reason and the skill name. (observable: server integration test of the stored log)

Agent editor, Context tab. After every save, the inherited section and the token
total are those of the newly stored set of attachments.

- AC-17: The system shall show the inherited documents that are not the agent's own attachments, for the selected repository, in a separate read-only section of the agent's Context tab that names the skill each comes from. (observable: server integration test and client component test; a document leaves the section after it is attached as own and returns after it is detached)
- AC-18: The system shall count in the token total of the agent's Context tab each usable effective document exactly once. (observable: client component test that ticks and unticks an inherited and a non-inherited document and compares the total after each save, and one where only own and inherited documents together exceed 20,000 tokens and the warning of SPEC-02 AC-7 appears)
- AC-19: removed — a duplicate of SPEC-02 AC-7, which applies to effective documents; its case is tested in AC-18.
- AC-20: IF an inherited document is unusable, THEN the system shall show the reason on its row in the inherited section of the agent's Context tab with a link to the skill. (observable: client component test)
- AC-26: WHILE a document from the repository's document list is inherited, the system shall keep its ordinary row in the agent's Context tab, with a checkbox to attach it as the agent's own. (observable: client component test, including that the inherited document is not counted in N of "N of M attached" until it is attached, and that a missing inherited document has no ordinary row)
- AC-27: removed — follows from AC-17, which shows only documents that are not own attachments; its cases are tested in AC-17.
- AC-28: removed — a duplicate of SPEC-02 AC-5, which counts own attachments only; its case is tested in AC-26.

Project Context page:

- AC-21: The system shall count in "Used by N agents" each agent once that has the document among its effective documents. (observable: server integration test with own, inherited, doubly attached and disabled-skill cases)

Skill editor, Context tab, continued:

- AC-22: WHEN two saves of the same skill's attachments overlap, the system shall store the complete set of one of them, never a mix. (observable: server integration test with parallel saves)
- AC-23: WHEN the user types in the filter field of the skill's Context tab, the system shall show only rows whose path contains the typed text, ignoring case. (observable: client component test)
- AC-24: WHEN the user activates Preview on a row of the skill's Context tab, the system shall show the document's current version as rendered Markdown, under the preview rules of SPEC-01. (observable: client component test)
- AC-25: WHILE the filter field of the skill's Context tab is not empty, the system shall keep reordering unavailable. (observable: client component test)
- AC-29: IF a listed document is too large, THEN the system shall show on its row in the skill's Context tab a "too large" label in place of the token estimate and the Preview action. (observable: client component test)
- AC-30: WHILE a too-large document is not attached to the skill, the system shall keep its checkbox in the skill's Context tab disabled. (observable: client component test)

Access:

- AC-31: IF the skill or the repository in a request to read or save skill attachments does not belong to the user's workspace, THEN the system shall answer with a not-found error. (observable: server integration test for read and save, each with a foreign skill and a foreign repository)

### Traceability

| AC | Story | Edge cases | NFR |
|---|---|---|---|
| AC-1 | US-1 | EC-1 | NFR-1, NFR-2 |
| AC-2 | US-1 | — | NFR-1 |
| AC-3 | US-1 | — | NFR-1 |
| AC-4 | US-1 | — | NFR-2 |
| AC-5 | US-2 | — | NFR-2 |
| AC-6 | US-2 | — | NFR-2 |
| AC-7 | US-1 | EC-1, EC-4, EC-11 | NFR-2 |
| AC-8 | US-1 | — | NFR-2 |
| AC-9 | US-1 | EC-4 | — |
| AC-10 | US-1 | — | — |
| AC-11 | US-1 | — | NFR-2 |
| AC-12 | US-1 | — | — |
| AC-13 | US-3 | EC-5, EC-6, EC-7, EC-8 | NFR-3, NFR-5 |
| AC-14 | removed | — | — |
| AC-15 | US-3 | EC-9 | — |
| AC-16 | removed | — | — |
| AC-17 | US-4 | EC-8, EC-9 | NFR-1, NFR-2 |
| AC-18 | US-4 | EC-5, EC-8 | — |
| AC-19 | removed | — | — |
| AC-20 | US-4 | EC-10 | NFR-1, NFR-2 |
| AC-21 | US-5 | EC-7, EC-9 | — |
| AC-22 | US-1 | EC-3 | — |
| AC-23 | US-1 | EC-2 | NFR-1 |
| AC-24 | US-1 | — | NFR-1 |
| AC-25 | US-1 | EC-2 | — |
| AC-26 | US-4 | EC-8 | NFR-1 |
| AC-27 | removed | — | — |
| AC-28 | removed | — | — |
| AC-29 | US-1 | EC-11 | NFR-2 |
| AC-30 | US-1 | EC-11 | — |
| AC-31 | US-1 | — | — |
| AC-32 | removed | — | — |
| AC-33 | removed | — | — |
| AC-34 | US-3 | EC-1, EC-10, EC-13 | NFR-2 |
| AC-35 | US-3 | EC-13 | NFR-4 |

## Edge cases

- EC-1: The repository has no local clone: the skill's tab shows the "not cloned" state and marks its attachments unusable; runs of agents that inherit them skip and record them. → AC-1, AC-7, AC-34
- EC-2: Attached documents are hidden by the filter: they stay attached and counted, and reordering waits until the filter is cleared. → AC-23, AC-25
- EC-3: The same skill is edited in two tabs: the last completed save wins as a whole, never a mix of both. → AC-22
- EC-4: The skill has an unusable attachment and the user changes others: the save succeeds, because the unusable one is not newly added. → AC-7, AC-9
- EC-5: Many skills with many documents: no hard limit applies to the sum; the warning is the only signal. → AC-13, AC-18
- EC-6: The skill has documents only for other repositories: its text still reaches the prompt, without documents. → AC-13
- EC-7: A skill is deleted, or unlinked from the agent: its documents are no longer inherited, from the next run on. → AC-13, AC-21
- EC-8: A document is both own and inherited, or comes from two skills: it is used and counted in the total once. When it is own, only its ordinary row shows it, ticked and counted in N. Otherwise the inherited section shows it under the first skill, and its ordinary row stays unticked and out of N. Detaching the own one returns it to the inherited section. → AC-13, AC-17, AC-18, AC-26
- EC-9: A skill is switched off and on again: its attachments stay stored; while it is off it contributes no documents to the agent's tab, total and runs. A document that is also own or comes from another active skill stays. → AC-15, AC-17, AC-21
- EC-10: An inherited document is unusable: the user cannot detach it in the agent editor; the row leads to the skill, where it can be detached. Until then runs skip and record it. → AC-20, AC-34
- EC-11: A document attached to the skill grows over the limit: its row shows "too large" as the reason, its checkbox stays available for detaching, and once detached it cannot be attached again. → AC-7, AC-29, AC-30
- EC-12: Mixed revisions after a resync during reading, a prompt over the model's context limit, and document text repeated by the model or the provider in logs: accepted: no handling — the same reasons as SPEC-02 EC-18, EC-19 and EC-20 apply to inherited documents.
- EC-13: An unusable document is both own and inherited, or comes from two skills: it is recorded once, as own when it is own, otherwise with the first skill. → AC-34, AC-35

## Non-functional requirements

- NFR-1: WCAG 2.1 AA for keyboard use: 100% of attach, detach, reorder, filter, preview and open-skill actions work without a pointer and have an accessible name. (observable: client component tests by role and name, plus one keyboard pass)
- NFR-2: 0 hard-coded user-facing strings in the new or changed UI; all come from the translation messages. (observable: code review and component tests under the app's translation provider)
- NFR-3: 0 additional LLM calls per run because of inherited documents; the shared intent step runs as today. (observable: server test comparing the stub's call count with and without them)
- NFR-4: 0 characters of document text in the messages and data that DevDigest itself writes from inherited documents to server logs, live run events and the run's Log tab. Paths, sizes, skip reasons and skill names are allowed. Finding titles written by the model and error messages of the LLM provider are outside this limit and keep today's behaviour (EC-12). (observable: test with a unique string planted in an inherited document and an LLM stub that does not repeat it, searched for in all three)
- NFR-5: Reading 100 effective documents of 50,000 characters each adds ≤ 2 s to the start of a run, on a local development machine. (observable: timed server run over a fixture clone)

## Inputs and provenance

| Input | Comes from | Handed over |
|---|---|---|
| Selected repository, ticks, order | user | client → server |
| Skill attachments, skill links and their enabled state | database | server → client; server for the run |
| Document text | repository files, default branch, local clone | server → reviewer-core → LLM; server → trace |

```mermaid
flowchart LR
  A[Agent's own documents] --> M[Effective documents]
  S[Documents of active skills, in skill order] --> M
  M --> D[Each document once, first position]
  D --> U{Usable?}
  U -- yes --> P[Project context block in the prompt]
  U -- no --> K[Skipped: path, reason, skill]
  P --> T[Run trace]
  K --> T
  K --> W[Warning in the run log]
```

### Contracts

- **Skill attachments** (server → client), for one skill and one repository: the same shape as the agent attachments of SPEC-02.
- **Save skill attachments** (client → server): repository, required; ordered list of document paths, required, 0 to 20, no duplicates. It replaces the whole set for that skill and repository.
- **Agent attachments** of SPEC-02 (server → client): gains the inherited documents that are not own attachments, an ordered list, required, may be empty. Each has path, state, reason and token estimate as in SPEC-02, plus the skill's id and name, both required.
- **Documents for the prompt**: unchanged from SPEC-02; it carries the usable effective documents.
- **Run trace**: as in SPEC-02, for the effective documents; a skipped document gains the skill name, optional, present only when it was inherited.

## Untrusted inputs

- Document text and paths of inherited documents → LLM prompt, stored trace, UI. The same delimiters, instructions and checks as in SPEC-02 (AC-16, AC-17, AC-18 and AC-31 there) apply, because they enter the same block.
- Paths in a save request → stored, later read from disk. Checked when saved (AC-9) and again at every run (SPEC-02 AC-21).
- Names of imported skills → run trace, run log and agent editor, shown as plain text.

## Open questions

None.
