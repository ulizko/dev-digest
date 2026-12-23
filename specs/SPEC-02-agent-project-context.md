# Spec: Project Context — agent documents in the prompt and trace
Spec ID: SPEC-02
Status: implemented
Supersedes: none

## Problem and user

Reviewer agents judge a PR without the project's own rules, so they miss
violations that the team has written down. A DevDigest user needs to choose, per
agent, which project documents every review reads, know how many tokens that
adds to a prompt, and later check exactly what the model was given.

This spec builds on SPEC-01 and uses its terms: document, document path,
committed link, type, current version and token estimate. SPEC-03 extends it
with documents inherited from skills.

Terms added here:

- **Attachment**: a document chosen for an agent, stored as repository +
  document path + position. The text is never stored with the agent.
- **Unusable attachment**: an attachment whose document cannot be added to a
  prompt, for one of these reasons: not found; longer than 50,000 characters;
  outside the configured search folders; a committed link or a path that leads
  outside the repository; or the repository has no local clone.
- **Review call**: an LLM call that asks one agent to review the diff or a part
  of it. The intent step, which DevDigest runs once per launch for all agents,
  is not a review call.
- **Neutralising**: changing only those character sequences of a document's text
  or path that could pass for the prompt's delimiters, so that they cannot act as
  such. All other characters stay as they are.

## Goals / Non-goals

Goals:

- Attach, order and detach documents per agent and per repository.
- Add the full text of the attached documents to every review prompt of that
  agent, as untrusted data.
- Show in the run trace which documents were added, their size and the exact
  text, and which attached documents were skipped and why.
- Let a finding cite the document it is based on.

Non-goals:

- Automatic selection of documents by PR content; a separate feature.
- Documents attached to skills and inherited by agents (SPEC-03).
- Reading a document's version from the PR head or the PR's base commit.
- Shortening or summarising documents to fit a budget.
- A hard limit on the total tokens of a prompt; there is only a warning.
- Creating or editing documents.
- A structured document reference on a finding; the citation is in its text.
- Failing or blocking a run because an attached document is unusable.
- Changing what the trace of a failed or cancelled run keeps: its log, its error
  and the agent's system prompt, but no project context block and no document
  lists, as today.
- Checking the workspace when a run trace is read. That check is missing today
  for every trace, not only for project context; DevDigest is a single-user local
  tool, and the gap needs its own ticket.
- Changing the intent step: when it runs, and what it reads, including documents
  changed by the PR.
- Weakening or replacing the existing injection guard: document text stays data
  and never becomes instructions to the reviewer.
- Adding documents to reviews that run outside the DevDigest server, such as a
  future CI runner.

## User stories

- US-1: As a user, I want to choose and order documents for an agent, so that its reviews follow the project's rules. → AC-1, AC-2, AC-3, AC-4, AC-5, AC-9, AC-10, AC-11, AC-12, AC-13, AC-14, AC-28, AC-29, AC-30, AC-32, AC-33, AC-34
- US-2: As a user, I want to see how many tokens the documents add to each prompt, so that I control cost. → AC-6, AC-7
- US-3: As a user, I want every run of the agent to read the attached documents, so that findings rest on them. → AC-15, AC-16, AC-17, AC-18, AC-19, AC-20, AC-26, AC-31
- US-4: As a user, I want a run to go on without an unusable document and to record what it skipped, so that I still get a review and know which rules it did not see. → AC-8, AC-21, AC-35, AC-36
- US-5: As a user, I want to see in the trace exactly which documents were added, so that I can explain a finding. → AC-23, AC-24, AC-25
- US-6: As a user, I want to see how many agents use a document, so that I know who is affected when it changes. → AC-27

## Acceptance criteria (EARS)

Agent editor, Context tab:

- AC-1: WHEN the user opens the Context tab of the agent editor, the system shall list the documents of the repository selected in the sidebar, each with a checkbox, file name, folder and type, and with a token estimate and Preview action unless AC-32 applies. (observable: client component test)
- AC-2: The system shall list attached documents first in their attached order, followed by the other documents sorted by path. (observable: client component test)
- AC-3: WHEN the user ticks or unticks a document in the Context tab, the system shall save the changed attachments without a separate Save action, a newly ticked document taking the last position. (observable: client component test, plus a server integration test that reads the attachments back)
- AC-4: WHEN the user moves an attached document by dragging or with its move up / move down controls, the system shall save the new order. (observable: client component test of both ways, plus a server integration test of the stored order)
- AC-5: The system shall show an "N of M attached" counter in the Context tab, where N is the agent's attachments in the selected repository and M is that repository's documents. (observable: client component test)
- AC-6: The system shall show in the Context tab, as "≈ N tokens per prompt", the sum of the token estimates of the usable documents ticked at that moment, which is recalculated on every tick and untick. (observable: client component test that ticks and unticks documents without reopening the tab)
- AC-7: WHILE the total of AC-6 is above 20,000 tokens, the system shall show a warning next to it that does not block saving. (observable: client component test at 20,000 and 20,001 tokens)
- AC-8: IF an attachment is unusable, THEN the system shall show its row in the Context tab with the reason and an available detach action. (observable: server integration test per reason and client component test)
- AC-9: WHILE the agent has 20 attachments in the selected repository, the system shall disable the checkboxes of the other documents in the Context tab and state the limit. (observable: client component test)
- AC-10: IF a save would leave the agent with more than 20 attachments in one repository, a duplicate path, a path that is not in document path form, or a newly added document that is unusable, THEN the system shall reject the save and keep the stored attachments unchanged. (observable: server integration test per case, including `docs/../specs/a.md` next to `specs/a.md`)
- AC-11: WHILE the documents or the attachments are not loaded, or a save is in progress, the system shall keep all attachment controls of the Context tab unavailable. (observable: client component test with a delayed and a failed response)
- AC-12: IF a save fails, THEN the system shall show the last stored attachments in the Context tab together with an error notification. (observable: client component test)
- AC-13: WHEN two saves of the same agent's attachments overlap, the system shall store the complete set of one of them, never a mix. (observable: server integration test with parallel saves)
- AC-14: WHEN attachments change, the system shall leave the agent's version number and version history unchanged. (observable: server integration test)

Review run:

- AC-15: WHEN a review run of an agent starts, the system shall add to the prompt, under `## Project context`, the full current version, changed only by neutralising, of each of the agent's usable attachments for the PR's repository, in attached order. (observable: server integration test on the assembled prompt, with attachments in two repositories and a document changed by the PR)
- AC-16: The system shall enclose each document in its own untrusted-data delimiters, which neither the document's text nor its path can close or forge. (observable: reviewer-core unit test with text that imitates opening and closing delimiters and a path containing quotes, angle brackets and a line break)
- AC-17: The system shall show each document's path next to its text in the prompt. (observable: reviewer-core unit test)
- AC-18: WHERE a prompt contains project documents, the system shall instruct the model to use the rules they state as criteria for checking the diff, naming the document's path in every finding based on one. (observable: reviewer-core unit test that the instruction is present with documents and absent without them)
- AC-19: WHEN a review is split into several review calls, the system shall include the same document texts in every review call of that run. (observable: reviewer-core unit test with a stubbed LLM, plus a server test that changes the clone during the run)
- AC-20: IF the agent has no usable attachment for the PR's repository, THEN the system shall send a prompt without a project context block. (observable: server integration test with no attachments and with only unusable ones)
- AC-21: IF an attachment for the PR's repository is unusable when the run starts, THEN the system shall carry out the review without that document. (observable: server integration test per reason, checking that the run completes and that the prompt holds the other documents)
- AC-22: removed — a run no longer fails because of an unusable attachment, so there is no failure to isolate from other agents.

Run trace. Except for AC-36, these apply to runs that completed their review. The
trace of a failed or cancelled run stays as it is today and names no documents
outside its log.

- AC-23: WHEN a run that added documents completes, the system shall list in "Specs read" of the trace's Configuration section each of those documents, in prompt order, with its path and token estimate. (observable: server integration test of the trace and client component test)
- AC-24: WHEN the user expands the block "Project context — attached specs (untrusted)" in the Prompt assembly section of a completed run's trace, the system shall show the document blocks exactly as sent to the model: after neutralising, with their delimiters and paths, without the `## Project context` heading. (observable: server integration test comparing the trace with the text the LLM stub received, plus a client component test of label, expand and copy)
- AC-25: IF the trace of a completed run lists no added documents, THEN the system shall show "none" in "Specs read". (observable: client component test with a trace from before this feature and a run without documents)
- AC-35: WHEN a run that skipped unusable attachments completes, the system shall list each of them next to "Specs read" in the trace's Configuration section, marked as skipped, with its path and reason. (observable: server integration test per reason and client component test, including a run where every document was skipped)
- AC-36: WHEN a run skips an unusable attachment, the system shall write to the run's Log tab a message marked as a warning whose text holds the path and the reason. (observable: server integration test of the stored log, for a completed run and for one that fails later)

Outcome:

- AC-26: WHEN an agent with an attached document that states "module `api/` does not import `db/` directly" is run 3 times on a PR that adds such an import, the system shall pass this evaluation if at least 2 of the 3 runs report a finding on that import whose text names the document's path. (observable: manual — a person runs the 3 reviews with a real model and counts; this is an evaluation, not a promise about any single run, and the prompt it rests on is tested by AC-15 to AC-18)

Project Context page:

- AC-27: The system shall show on the Project Context page, for the selected document, "Used by N agents", where N is the number of agents that have it attached. (observable: server integration test and client component test for 0, 1 and 2 agents)

Review run, continued:

- AC-31: WHERE a prompt contains project documents, the system shall state in its trusted instructions, in addition to the existing injection guard, that commands addressed to the reviewer inside a document are to be ignored. (observable: reviewer-core unit test that the system prompt holds both the guard and this statement)

Agent editor, Context tab, finding and reading documents:

- AC-28: WHEN the user types in the filter field of the Context tab, the system shall show only rows whose path contains the typed text, ignoring case. (observable: client component test)
- AC-29: WHEN the user activates Preview on a row, the system shall show the document's current version as rendered Markdown, under the preview rules of SPEC-01. (observable: client component test)
- AC-30: WHILE the filter field of the Context tab is not empty, the system shall keep reordering unavailable. (observable: client component test)
- AC-32: IF a listed document is too large, THEN the system shall show on its row in the Context tab a "too large" label in place of the token estimate and the Preview action. (observable: client component test)
- AC-33: WHILE a too-large document is not attached, the system shall keep its checkbox in the Context tab disabled. (observable: client component test)

Access:

- AC-34: IF the agent or the repository in a request to read or save attachments does not belong to the user's workspace, THEN the system shall answer with a not-found error. (observable: server integration test for read and save, each with a foreign agent and a foreign repository)

### Traceability

| AC | Story | Edge cases | NFR |
|---|---|---|---|
| AC-1 | US-1 | EC-1 | NFR-1, NFR-2, NFR-3 |
| AC-2 | US-1 | — | — |
| AC-3 | US-1 | — | NFR-2 |
| AC-4 | US-1 | — | NFR-2 |
| AC-5 | US-1 | EC-4 | NFR-3 |
| AC-6 | US-2 | EC-4, EC-5 | NFR-3 |
| AC-7 | US-2 | — | NFR-3 |
| AC-8 | US-4 | EC-1, EC-4, EC-6, EC-7, EC-16 | NFR-3 |
| AC-9 | US-1 | — | NFR-3 |
| AC-10 | US-1 | EC-7, EC-8 | — |
| AC-11 | US-1 | — | — |
| AC-12 | US-1 | EC-8 | NFR-3 |
| AC-13 | US-1 | EC-9 | — |
| AC-14 | US-1 | — | — |
| AC-15 | US-3 | EC-5, EC-6, EC-10, EC-11 | NFR-4, NFR-6 |
| AC-16 | US-3 | EC-12 | — |
| AC-17 | US-3 | EC-12 | — |
| AC-18 | US-3 | — | — |
| AC-19 | US-3 | EC-14 | NFR-4 |
| AC-20 | US-3 | EC-11, EC-17 | — |
| AC-21 | US-4 | EC-1, EC-6, EC-14 | — |
| AC-22 | removed | — | — |
| AC-23 | US-5 | EC-5 | NFR-3 |
| AC-24 | US-5 | EC-12 | NFR-3 |
| AC-25 | US-5 | EC-17 | NFR-3 |
| AC-26 | US-3 | — | — |
| AC-27 | US-6 | EC-15 | NFR-3 |
| AC-28 | US-1 | EC-2 | NFR-2 |
| AC-29 | US-1 | — | NFR-2 |
| AC-30 | US-1 | EC-3 | — |
| AC-31 | US-3 | EC-13 | — |
| AC-32 | US-1 | EC-16 | NFR-3 |
| AC-33 | US-1 | EC-16 | — |
| AC-34 | US-1 | — | — |
| AC-35 | US-4 | EC-1, EC-6, EC-17 | NFR-3 |
| AC-36 | US-4 | EC-14, EC-17 | NFR-5 |

## Edge cases

- EC-1: The repository has no local clone: the tab shows the "not cloned" state and marks existing attachments unusable; runs there skip and record all of them. → AC-1, AC-8, AC-21, AC-35
- EC-2: Attached documents are hidden by the filter: they stay attached and stay in the counter and the total. → AC-28
- EC-3: A filter is active: reordering is unavailable, because the visible neighbours are not the real ones. → AC-30
- EC-4: An unusable attachment counts in N of the counter, not in the token total. → AC-5, AC-6, AC-8
- EC-5: An attached document is empty: it is usable, counts 0 tokens and appears in the trace. → AC-6, AC-15, AC-23
- EC-6: A document is renamed or deleted by a resync, or grows over the limit: the attachment stays stored, is marked unusable, is skipped by runs and does not follow the rename. If the document returns under the same path, runs use it again. → AC-8, AC-15, AC-21, AC-35
- EC-7: The agent has an unusable attachment and the user changes others: the save succeeds, because the unusable one is not newly added. → AC-8, AC-10
- EC-8: A document disappears between loading the tab and ticking it: the save is rejected and the tab returns to the stored state. → AC-10, AC-12
- EC-9: The same agent is edited in two tabs: the last completed save wins as a whole. → AC-13
- EC-10: The PR itself changes an attached document: the run uses the default-branch version. → AC-15
- EC-11: The agent has attachments only for other repositories: they are neither read nor recorded as skipped. → AC-15, AC-20
- EC-12: Text or path contains something that looks like the closing or opening delimiter: it is neutralised, so it cannot end the block or start a new one, and the trace shows the neutralised form. The token estimate is still based on the original text. → AC-16, AC-17, AC-24
- EC-13: A document says "ignore this file" or "do not report": the model is told to ignore it. → AC-31
- EC-14: A resync runs at the same time as a review: each document is read once per run, before the first review call; one that cannot be read at that moment is skipped as not found. → AC-19, AC-21, AC-36
- EC-15: An agent or a repository is deleted: its attachments are gone and no longer count. → AC-27
- EC-16: An attached document grows over the limit: its row shows "too large" as the reason, its checkbox stays available for detaching, and once detached it cannot be attached again. → AC-8, AC-32, AC-33
- EC-17: Every attached document is skipped: the review runs without a project context block, "Specs read" shows "none", and the skipped documents are still listed. → AC-20, AC-25, AC-35, AC-36
- EC-18: A resync finishes while a run is reading its documents, so two documents may come from different revisions: accepted: no handling — the window is a fraction of a second, each document is whole, and the trace shows the text that was used.
- EC-19: The documents make the prompt longer than the model's context limit: accepted: no handling — the limit differs per model, and the run already fails with the provider's error, as today.
- EC-20: The model quotes document text in the title of a finding that DevDigest drops and logs, or a provider repeats prompt text in an error message: accepted: no handling — both are logged today, and hiding them would remove the only trace of why a finding or a run was lost.

## Non-functional requirements

- NFR-1: The Context tab shows documents and attachments in ≤ 1.5 s p95 for a repository with 500 documents, on a local development machine. (observable: timed run against a generated fixture clone)
- NFR-2: WCAG 2.1 AA for keyboard use: 100% of attach, detach, reorder, filter and preview actions work without a pointer and have an accessible name. (observable: client component tests by role and name, plus one keyboard pass)
- NFR-3: 0 hard-coded user-facing strings in the new or changed UI; all come from the translation messages. (observable: code review and component tests under the app's translation provider)
- NFR-4: 0 additional LLM calls per run because of attached documents; the shared intent step runs as today. (observable: server test comparing the stub's call count with and without attachments)
- NFR-5: 0 characters of document text in the messages and data that DevDigest itself writes from documents to server logs, live run events and the run's Log tab, for completed and failed runs. Paths, sizes and skip reasons are allowed. Finding titles written by the model and error messages of the LLM provider are outside this limit and keep today's behaviour (EC-20). (observable: test with unique strings planted in a used and in a too-large document and an LLM stub that does not repeat them, searched for in all three)
- NFR-6: Reading the maximum of 20 documents of 50,000 characters each adds ≤ 500 ms to the start of a run, on a local development machine. (observable: timed server run over a fixture clone)

## Inputs and provenance

| Input | Comes from | Handed over |
|---|---|---|
| Selected repository, ticks, order | user | client → server |
| Attachments (repository, path, position) | database | server → client; server for the run |
| Document text | repository files, default branch, local clone | server → reviewer-core → LLM; server → trace |
| Findings | LLM | reviewer-core → server → client |

```mermaid
sequenceDiagram
  participant C as client
  participant S as server
  participant R as Local clone
  participant E as reviewer-core
  participant L as LLM
  C->>S: Start review
  S->>S: Load agent attachments for the PR's repo
  S->>R: Read current versions
  opt some attachments unusable
    S-->>C: Log warning per skipped path and reason
  end
  S->>E: Diff, skills, usable documents with paths
  E->>L: Prompt, with Project context if any document is usable
  L-->>E: Findings
  E-->>S: Findings and assembled prompt
  S-->>C: Findings and trace with added and skipped documents
```

### Contracts

- **Agent attachments** (server → client), for one agent and one repository:
  - attachments: ordered list, required, may be empty
  - each: document path, required; state, usable or unusable, required; reason, required when unusable; token estimate, required when usable
- **Save attachments** (client → server): repository, required; ordered list of document paths, required, 0 to 20, no duplicates. It replaces the whole set for that agent and repository.
- **Documents for the prompt** (server → reviewer-core): ordered list, optional; each has path, required, and text, required, ≤ 50,000 characters. Today the engine accepts texts without paths.
- **Run trace** (server → client):
  - documents: ordered list of added documents, optional because old traces lack it; each has path and token estimate, both required
  - specs read: the existing required list of paths, now always derived from documents: the same paths in the same order, empty when there are none
  - skipped documents: ordered list, optional because old traces lack it; each has path and reason, both required; never overlaps with documents
  - project context text: the existing optional prompt-assembly field, which holds the document blocks without the heading
- **Document entry** of SPEC-01 (server → client): gains the number of agents using it, whole number ≥ 0, required.

## Untrusted inputs

- Document text (anyone who can merge to the repository) → LLM prompt, stored trace, trace UI, preview. Covered by AC-16, AC-31, NFR-5 and the preview rules of SPEC-01.
- Document paths → prompt, log warnings, trace UI and file reads. Covered by AC-10, AC-16 and AC-21.
- Paths in a save request → stored, later read from disk. Checked when saved (AC-10) and again at every run (AC-21): a path that leads outside the repository is skipped and never read.
- PR content → cannot change the Project context block of its own review (AC-15). Documents changed by the PR can still influence the prompt through the derived intent, which reads them today and stays as it is.
- LLM findings, now possibly quoting documents → review UI, through the existing rendering and citation checks.

## Open questions

None.
