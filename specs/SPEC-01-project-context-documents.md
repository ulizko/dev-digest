# Spec: Project Context — document discovery and page
Spec ID: SPEC-01
Status: implemented
Supersedes: none

## Problem and user

A DevDigest user keeps specs, design docs and engineering insights as Markdown
files in the reviewed repository, but DevDigest neither shows them nor says how
large they are. Before choosing which documents reviewers should read, the user
needs to find them, read them and see their size in tokens.

This is the first of three specs:

- SPEC-01 (this one) finds the documents and shows them on a read-only page.
- SPEC-02 attaches documents to agents, adds them to the prompt and shows them
  in the run trace.
- SPEC-03 attaches documents to skills, and agents inherit them.

Terms used in all three:

- **Document**: a `.md` file of a repository that sits, at any depth, under a
  folder with a search-folder name. With the default names the rule is
  `**/{specs,docs,insights}/**/*.md`. A committed link, or a file reached
  through one, is never a document.
- **Committed link**: a symbolic link stored in the repository, wherever it
  points. In a local clone it may appear as a real link or as a plain file that
  holds only the target's path; both are the same thing here.
- **Document path**: the path relative to the repository root, exactly as the
  document list returns it: no leading slash, no `.` or `..` segments, no empty
  segments. A path in any other form does not name a document, even if it would
  lead to the same file.
- **Type**: the name of the search folder a document sits in. When several are
  nested, the innermost one: `e2e/docs/specs/a.md` has type `specs`.
- **Current version**: the text in the local clone, which holds the default
  branch as of the last resync. Never the PR head.
- **Token estimate**: characters of the document's text divided by 4, rounded
  up, shown with `≈`. This is the estimate DevDigest already shows for prompts
  and skills.
- **Refresh**: the existing resync of the repository, started from this page. It
  succeeds when the local clone has been updated to the latest default branch,
  even if the code re-indexing that follows does not succeed.
- **Last sync**: the last time the local clone was brought up to date with
  GitHub, by cloning or by a resync, wherever it was started. The "synced" time
  in the sidebar is something else: a pull request sync also moves it.

## Goals / Non-goals

Goals:

- Find every document of the active repository.
- Read a document and see its token estimate without leaving DevDigest.
- Let one server-wide setting define the search folders.
- Bring the documents up to date with GitHub from the page.
- Show how many tokens all documents hold and how fresh they are.

Non-goals:

- Creating, uploading, editing, moving or deleting documents; the page is
  view-only. Every Refresh replaces the local copy with the version on GitHub,
  so an edit would be lost unless DevDigest also committed and pushed it.
- A chunk index, embeddings or a coverage score. The page shows a token total
  where the design shows chunks.
- Automatic or scheduled refresh.
- Changing the existing resync, except for two things Refresh needs: it uses the
  repository's real default branch, and it reports its outcome.
- Attaching documents from this page; attaching happens in the editors
  (SPEC-02, SPEC-03).
- "Used by N agents": it needs attachments, so SPEC-02 adds it.
- Automatic selection of documents by PR content; a separate feature.
- Search folders per repository.
- Finding `.md` files outside the search folders, such as an `INSIGHTS.md` at a
  package root.
- Full-text search inside documents; the filter matches paths only.

## User stories

- US-1: As a user, I want to see all documents of the active repository, so that I know what reviewers could be given. → AC-1, AC-2, AC-4, AC-5, AC-8, AC-9, AC-10, AC-11, AC-17, AC-29
- US-2: As a user, I want to read a document in place, so that I can judge whether it is relevant. → AC-6, AC-13, AC-14, AC-15, AC-16, AC-23, AC-24
- US-3: As a user, I want to see each document's size in tokens and the total, so that I know the cost before I use them. → AC-4, AC-12, AC-25, AC-26
- US-4: As the person running DevDigest, I want to configure the search folders, so that repositories with another layout work. → AC-2, AC-3
- US-5: As a user, I want to refresh the list and see how old it is, so that I work with up-to-date documents. → AC-7, AC-18, AC-19, AC-20, AC-21, AC-22, AC-27, AC-28, AC-30

## Acceptance criteria (EARS)

- AC-1: WHEN the user selects "Project Context" in the sidebar, the system shall open the Project Context page of the active repository. (observable: client component test of the navigation item and its target)
- AC-2: The system shall list on the Project Context page every document of the repository that lies under a configured search folder, with `specs`, `docs` and `insights` as the default folders. (observable: server test on a fixture Git clone with nested, root-level and non-matching files and with committed links to a file and to a folder, checked out both as real links and as plain files; with default and custom folders)
- AC-3: IF the search-folder setting is empty or contains an entry that is not a plain folder name, THEN the system shall stop at server startup with an error naming the setting. (observable: server unit test of config loading with an empty value, `..`, `/docs` and `a/b`)
- AC-4: The system shall show for each document in the list its file name, folder, type and token estimate. (observable: client component test)
- AC-5: WHEN the user types in the filter field of the page, the system shall show only documents whose path contains the typed text, ignoring case. (observable: client component test)
- AC-6: WHEN the user selects a document in the list, the system shall show its current version as rendered Markdown in the right pane. (observable: client component test, plus a server integration test of the returned text)
- AC-7: WHEN the user activates Refresh on the page, the system shall update the repository's local clone, through the existing resync, to the latest state of the branch that is the default branch on GitHub, whatever its name. (observable: server integration test with a remote that gained a document, for a default branch `main`, a default branch `develop` without a `main` branch, and a default branch `develop` next to a `main` branch with other documents; plus a client component test of the button)
- AC-8: IF the repository has no documents under the search folders, THEN the system shall show an empty state on the page that names the configured folders. (observable: client component test)
- AC-9: IF the repository has no local clone, THEN the system shall show on the page a "repository is not cloned" state that differs from the empty state. (observable: server integration test and client component test)
- AC-10: IF the document list cannot be loaded, THEN the system shall show an error state with a Retry action on the page. (observable: client component test)
- AC-11: WHILE the document list is loading, the system shall show a loading placeholder in place of the list. (observable: client component test)
- AC-12: IF a document is longer than 50,000 characters, THEN the system shall show in the list a "too large" label with the limit in place of its token estimate. (observable: server test at 50,000 and 50,001 characters, plus a client component test)
- AC-13: IF the selected document no longer exists when its text is requested, THEN the system shall show a "document not found" message in the right pane. (observable: server integration test and client component test)
- AC-14: IF a requested path is not the document path of a document of a repository in the user's workspace, THEN the system shall answer the request with a not-found error. (observable: server tests with `../`, `docs/../specs/a.md`, `./docs/a.md`, an absolute path, a `.md` file outside the search folders, a repository of another workspace, and committed links that point out of the clone, inside the clone and into Git's metadata, checked out both as real links and as plain files)
- AC-15: The system shall render the preview without executing raw HTML from the document. (observable: client component test with a script tag and an event-handler attribute)
- AC-16: The system shall render the preview without loading remote images from the document. (observable: client component test with a Markdown image)
- AC-17: IF the filter text matches no document, THEN the system shall show a "no matching documents" message on the page. (observable: client component test)
- AC-18: WHEN Refresh succeeds, the system shall show on the page the document list of the updated clone. (observable: client component test in which the list gains and loses a document)
- AC-19: WHILE Refresh is running, the system shall show its progress on the page. (observable: client component test)
- AC-20: WHILE Refresh is running, the system shall keep the Refresh control unavailable. (observable: client component test)
- AC-21: IF Refresh ends without updating the local clone, THEN the system shall show on the page a message that the documents were not updated, with the reason. (observable: server integration test with an unreachable remote and with a resync that could not be started, plus a client component test)
- AC-22: IF Refresh ends without updating the local clone or its outcome is not confirmed, THEN the system shall keep showing the document list of the local clone. (observable: client component test)
- AC-23: IF the text of a document longer than 50,000 characters is requested, THEN the system shall answer with a "too large" state that carries no text. (observable: server integration test, including a document that grew over the limit after it was listed)
- AC-24: WHEN the user selects a document whose text answer is "too large", the system shall show a "too large" message with the limit in the right pane. (observable: client component test)
- AC-25: The system shall show in the page footer the number of documents in the repository. (observable: client component test, including an active filter that does not change the number)
- AC-26: The system shall show in the page footer the sum of the token estimates of all usable documents as "≈ N tokens total". (observable: client component test with a too-large document and an active filter)
- AC-27: The system shall show in the page footer how long ago the last sync of the local clone was. (observable: server integration test that a resync moves the time and a pull request sync does not, plus a client component test)
- AC-28: IF the time of the last sync is not known, THEN the system shall say so in the page footer. (observable: client component test)
- AC-29: IF a request for the document list, for starting a Refresh or for its outcome names a repository outside the user's workspace, THEN the system shall answer with a not-found error. (observable: server integration test of the three requests with a repository of another workspace)
- AC-30: IF the outcome of Refresh is not known within the time in NFR-6, THEN the system shall show on the page a message that the update is not confirmed. (observable: client component test with fake timers)

### Traceability

| AC | Story | Edge cases | NFR |
|---|---|---|---|
| AC-1 | US-1 | — | NFR-2, NFR-3 |
| AC-2 | US-1, US-4 | EC-1, EC-2, EC-3, EC-10 | NFR-1, NFR-5 |
| AC-3 | US-4 | EC-4 | — |
| AC-4 | US-1, US-3 | EC-1, EC-5 | NFR-3 |
| AC-5 | US-1 | — | NFR-2 |
| AC-6 | US-2 | EC-5, EC-12 | NFR-2 |
| AC-7 | US-5 | EC-8, EC-11 | — |
| AC-8 | US-1 | — | NFR-3 |
| AC-9 | US-1 | EC-8 | NFR-3 |
| AC-10 | US-1 | — | NFR-3 |
| AC-11 | US-1 | — | — |
| AC-12 | US-3 | EC-9 | NFR-3 |
| AC-13 | US-2 | EC-7 | NFR-3 |
| AC-14 | US-2 | EC-3 | NFR-4 |
| AC-15 | US-2 | — | — |
| AC-16 | US-2 | — | — |
| AC-17 | US-1 | EC-6 | NFR-3 |
| AC-18 | US-5 | EC-7, EC-12 | NFR-1 |
| AC-19 | US-5 | EC-13 | NFR-3, NFR-6 |
| AC-20 | US-5 | EC-11 | — |
| AC-21 | US-5 | EC-8 | NFR-3 |
| AC-22 | US-5 | EC-13 | — |
| AC-23 | US-2 | EC-14 | NFR-4 |
| AC-24 | US-2 | EC-14 | NFR-3 |
| AC-25 | US-3 | — | NFR-3 |
| AC-26 | US-3 | — | NFR-3 |
| AC-27 | US-5 | — | NFR-3 |
| AC-28 | US-5 | EC-15 | NFR-3 |
| AC-29 | US-1 | — | — |
| AC-30 | US-5 | EC-13 | NFR-3, NFR-6 |

## Edge cases

- EC-1: A document sits under nested search folders (`docs/specs/a.md`): it is listed once, and its type is the innermost folder. → AC-2, AC-4
- EC-2: Files in Git's own metadata folder match the pattern, for example after a branch named `docs/x.md`: they are not documents and are not listed. → AC-2
- EC-3: A committed link to a file or a folder: it is not listed and cannot be opened, whether it points out of the clone, inside it or into Git's metadata, and whether the clone holds it as a real link (older clones) or as a plain file (newer ones). → AC-2, AC-14
- EC-4: The setting is absent: the defaults apply. An empty value is an error, not a request for defaults. → AC-3
- EC-5: An empty document: it is listed with `≈ 0 tokens`, and its preview is empty. → AC-4, AC-6
- EC-6: The filter matches nothing: the page says no document matches, which differs from the empty state of AC-8. → AC-17
- EC-7: A document is deleted or renamed by a resync while the page is open: opening the old row gives "document not found", and Refresh removes the row. → AC-13, AC-18
- EC-8: Cloning is still in progress or has failed: the page shows the "not cloned" state; Refresh cannot update a missing clone and says so. → AC-7, AC-9, AC-21
- EC-9: A document of exactly 50,000 characters is within the limit. → AC-12
- EC-10: A repository with hundreds of documents: all are listed, without a silent cut-off. → AC-2
- EC-11: Refresh is started in two tabs: each tab blocks its own control and shows the outcome of the refresh it started. → AC-7, AC-20
- EC-12: Refresh changes the document that is open: the right pane shows the updated version. → AC-6, AC-18
- EC-13: The outcome of Refresh stays unknown, for example after a server restart: after the time in NFR-6 the page stops showing progress and says that the update is not confirmed, not that it failed, because the resync may still succeed. The list stays visible. → AC-19, AC-22, AC-30
- EC-14: A document grows over the limit between listing and opening: the pane shows "too large", not a cut-off text. → AC-23, AC-24
- EC-15: The repository was cloned before DevDigest recorded this time: the footer says the time is unknown until the next resync. → AC-28

## Non-functional requirements

- NFR-1: The document list responds in ≤ 1 s p95 for a clone with 500 documents of up to 50,000 characters each, on a local development machine. (observable: timed server run over a generated fixture clone)
- NFR-2: The page meets WCAG 2.1 AA for keyboard use: 100% of its controls are reachable and operable by keyboard and have an accessible name. (observable: client component tests by role and name, plus one keyboard pass)
- NFR-3: 0 hard-coded user-facing strings on the page; all come from the translation messages. (observable: code review and component tests under the app's translation provider)
- NFR-4: 0 characters of document text in server logs, for successful and failed requests. (observable: server test that plants a unique string in a document and searches the captured logs)
- NFR-5: 0 LLM calls to list, measure or preview documents. (observable: server test with an LLM stub that fails when called)
- NFR-6: Refresh shows progress for ≤ 120 s; without a known outcome by then, AC-30 applies. (observable: client component test with fake timers)

## Inputs and provenance

| Input | Comes from | Handed over |
|---|---|---|
| Active repository | user, sidebar selection | client → server |
| Filter text | user | stays in the client |
| Search folders | server configuration | server only; names returned to the client for the empty state |
| Document paths and text | repository files, default branch, local clone | server → client |

```mermaid
sequenceDiagram
  participant U as User
  participant C as client
  participant S as server
  participant R as Local clone
  U->>C: Open Project Context
  C->>S: Request document list of the repo
  S->>R: Find documents, measure text
  S-->>C: Paths, types, token estimates
  U->>C: Select a document
  C->>S: Request document text
  S->>R: Read current version
  S-->>C: Text, or too large
  U->>C: Refresh
  C->>S: Start resync
  S-->>C: Refresh identifier
  S->>R: Update to latest default branch from GitHub
  C->>S: Request outcome by identifier
  S-->>C: Updated, or not updated with a reason
  C->>S: Request document list of the repo
```

### Contracts

The shared contracts already hold an unused "Project Context" file shape (path,
content, size, updated time). It lacks type, token estimate and state.

- **Document list** (server → client):
  - search folders: list of names, required, at least 1
  - clone state: available or not cloned, required
  - last sync: date and time, optional; absent when unknown
  - documents: list, required, may be empty; the footer's number and token total follow from it
- **Document entry** (server → client):
  - path: document path, required
  - type: text, required; not a fixed set, because the folders are configurable
  - state: usable or too large, required
  - token estimate: whole number ≥ 0; required when usable, absent when too large
- **Document text request** (client → server): repository, required; document path, required.
- **Document text** (server → client):
  - path: document path, required
  - state: usable or too large, required
  - text: ≤ 50,000 characters; required when usable (may be empty), absent when too large
  - token estimate: required when usable, absent when too large
- **Refresh request** (client → server): repository, required.
- **Refresh started** (server → client): refresh identifier, required when the resync was started; when it could not be started, the outcome "not updated" with a reason instead.
- **Refresh outcome request** (client → server): repository, required; refresh identifier, required.
- **Refresh outcome** (server → client): state (running, updated or not updated), required; reason, required when not updated. Today's resync runs in the background and reports neither whether the clone was updated nor why it was not; the page needs both, for the refresh it started.

## Untrusted inputs

- Document text (anyone who can merge to the repository) → rendered in the preview pane. Covered by AC-15, AC-16 and NFR-4.
- File and folder names in the repository → list and error messages in the UI, shown as plain text; file reads on the server. Covered by AC-14.
- Path in the text request → file read on the server. Covered by AC-14.
- Error text from Git or GitHub when Refresh fails → reason on the page (AC-21), shown as plain text and without credentials.

## Open questions

None.
