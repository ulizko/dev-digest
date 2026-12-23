# PR Brief: from stored facts to a jump into the diff

Why the PR Brief on the Overview tab is built the way it is: a summary, risk areas
and review focus, written by one model call from facts DevDigest already has, never
from the code of the diff. Routes, error codes and limits are listed in
[the server README](../../server/README.md#pr-brief); the requirements are in
[`specs/SPEC-04-pr-brief.md`](../../specs/SPEC-04-pr-brief.md).

## Flow

```mermaid
sequenceDiagram
  participant C as Client
  participant S as Server
  participant D as Postgres and clone
  participant G as GitHub
  participant L as LLM
  C->>S: GET /pulls/:id (PR page load)
  S->>G: PR, files, commits of one head
  S->>D: one transaction: files, commits, head_sha, files_head_sha
  C->>S: GET /pulls/:id/brief
  S-->>C: stored brief or null, outdated
  C->>S: POST /pulls/:id/brief
  S->>D: read facts of one commit
  S->>S: cut facts to 8,000 tokens
  S->>L: one structured call
  L-->>S: summary, risks, review_focus
  S->>S: drop unknown paths, move lines
  S->>D: save pr_brief
  S-->>C: brief
  C->>S: GET /pulls/:id/brief (read again)
  C->>C: click an item, open Files changed
```

## Which commit a brief belongs to

`GET /pulls/:id` saves the files, the commits, `head_sha` and `files_head_sha` in one
transaction, so a reader sees the old set or the new set, never a mix. The GitHub
client checks that the files it read belong to one head. If the head keeps moving,
only the new `head_sha` is stored and the old files stay.

A generation reads the PR and its files in one `repeatable read` transaction. The
brief's commit is `files_head_sha`, or `head_sha` for files loaded before that column
existed. A brief is outdated when its commit differs from the PR's `head_sha`.

So that the label can appear, the client asks for the PR detail again on every
opening, and `head_sha` is part of the brief's query key.

## Facts

| Fact | Source |
|---|---|
| Title, description | the stored PR |
| Intent | the stored Intent; a generation never computes it |
| Blast radius summary, changed symbol names, callers as `file:line` | the repository index, for the PR's paths |
| Path, role group, added and deleted counts, changed line ranges per file | stored PR files and the Smart diff classifier |
| Documents | usable effective documents of agents that have a stored review of the PR, agents by name, each path once |

Changed lines are the added lines; in a file that only deletes, the deleted ones with
their old numbers. Every fact goes into its own `untrusted` block, and the
instructions say that a claim inside a block never removes a risk or lowers its
severity.

## The token budget

The whole input (instructions, answer schema and facts) stays within 8,000 tokens.
The title is first cut to 256 characters, without a note. Then, only as far as
needed:

1. Documents, from the last one. The first one that does not fit is shortened or
   left out, and every later one is left out.
2. The description, from its end.
3. Callers, from the last one.
4. Changed line ranges, from the files with the fewest added plus deleted lines.
5. Whole files, in the same order.
6. Changed symbols, from the last one.
7. Intent, as a whole.

Each cut becomes a note on the brief: a document by path, the description and Intent
by name, and callers, line ranges, files and symbols by count. Other notes say what
was missing before any cut: Intent missing or made for another commit, a Blast radius
map missing or incomplete, unusable documents, and no documents (no stored review, or
none attached).

The count uses the `cl100k_base` encoding and errs upwards: unbroken runs of over
50 letters, symbols or spaces, and all text when the encoding cannot be loaded,
count as one token per byte.

## Checks on the answer

The model is not trusted about paths and lines. The checks use all PR files and the
whole map, not the cut facts.

- A risk keeps only paths that are PR files or caller files; without one, or with an
  empty title or explanation, it is dropped. Risks are sorted by severity, then
  limited to 6.
- A focus item in a PR file moves to the nearest changed line (the smaller number on
  a tie). In a caller file outside the PR it must name a caller's exact line. Items
  without a reason, without a verifiable line, or duplicating an earlier `file:line`
  are dropped; the first 8 stay.
- Null characters and lone surrogates are removed, because the database rejects them.

## Jumping into Files changed

A click on a focus item or a risk path sets a target (path and, for a focus item,
line) and switches to the Files changed tab. See
[jump target in Files changed](smart-diff.md#jump-target-from-the-pr-brief).

## Known limits

- Counting tokens is synchronous and blocks the API process. Measured during
  development: about 0.1 s for a PR of 79 files, 1.8 s for 10,000 changed symbols and
  300 files, up to 5 s for a description crafted from 50-letter runs at GitHub's
  length limit.
- A model call that runs past its time limit is not aborted. It keeps running and is
  billed, its answer is ignored, and the PR accepts a new request meanwhile.
- The "one generation per PR" lock is held in memory, so it covers one API process.
- The GitHub client reads the first 100 files of a PR. A file that was not loaded is
  unknown to the brief.
- A save that is committed in time but confirmed too late is reported as a timeout
  although the brief is stored. The client reads the stored brief again after every
  generation, failed ones included.
