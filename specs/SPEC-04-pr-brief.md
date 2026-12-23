# Spec: PR Brief — summary, risk areas and review focus on Overview
Spec ID: SPEC-04
Status: implemented
Supersedes: none

## Problem and user

A reviewer often opens someone else's pull request cold: they do not know why the
change exists, what in it is risky, or which file to read first. DevDigest already
answers part of this with Intent, Blast radius and Smart Diff, but the answers are
separate and none says where to start.

The PR Brief puts them in one card on the Overview tab and adds three parts written
by the model: a summary, Risk areas and Review focus. The model gets facts that are
already computed, never the code of the diff. This keeps the call small and cheap,
and lets the system check every file and line the model names.

This spec uses the terms document, active skill and effective documents of an agent
from SPEC-01, SPEC-02 and SPEC-03.

Terms added here:

- **PR file**: a changed file of the PR that DevDigest has loaded, by its new path.
- **Map file**: a file of a caller in the PR's Blast radius map.
- **Changed lines** of a PR file: the lines it adds, numbered as in the new version;
  for a file that only deletes, the deleted lines, numbered as in the old version. A
  file whose diff text is not available has no known changed lines.
- **Reviewing agent**: an existing agent that has a stored review of this PR. A
  failed, cancelled or running run that stored no review does not count. An agent
  disabled after its review still counts.
- **Brief documents**: the usable effective documents, for the PR's repository, that
  the reviewing agents have at the moment of generation. Agents are taken in name
  order; a document found more than once keeps its first position.
- **Latest scored reviews** of a PR: the latest stored review of each agent, without
  those that have no score. An agent's older scored review does not stand in for a
  latest one without a score.
- **Head commit**: the PR's latest commit according to the last GitHub answer that
  DevDigest stored; opening the PR page asks GitHub and stores the answer. A commit
  pushed to GitHub is not the head commit until DevDigest has seen it this way. When
  GitHub cannot be reached, the stored one stays. If a slow, older answer is stored
  last, the next page load corrects it.
- **Outdated brief**: a brief whose commit is not the PR's head commit.
- **Missing map**: a Blast radius map marked as degraded that has no changed symbols
  and no callers. **Incomplete map**: one marked as degraded that has some. A map not
  marked as degraded is complete, even with no callers.

## Goals / Non-goals

Goals:

- Give a reviewer one card that says what the PR does and why, what is risky, and
  what to read first.
- Take the reviewer from an item of the card to its place in Files changed.
- Spend exactly one model call per generation, and none on reading a brief.
- Show only files and lines that exist in the PR or in its Blast radius map.

Non-goals:

- Sending diff hunk bodies or other code of the PR to the model.
- Sending review findings to the model.
- Sending the linked issue's text separately; Intent is already built from it.
- Computing Intent or refreshing the Blast radius index as part of a generation.
- Generating or regenerating a brief without a click.
- Marking a brief outdated for any reason other than a new head commit.
- Choosing documents or an agent in the brief.
- Line numbers or line ranges in Risk areas; a risk names files only.
- Shareable links to a file or line of Files changed.
- A history of earlier briefs; a new brief replaces the old one.
- Changes to what the Intent, Blast radius and Prior PRs blocks show.
- Posting the brief to GitHub.
- A link to GitHub in the "File not in this PR's diff" message.

## User stories

- US-1: As a reviewer, I want to generate a brief for a PR, so that I understand the change before reading code. → AC-1, AC-2, AC-3, AC-4, AC-5, AC-29, AC-30, AC-33
- US-2: As a reviewer, I want to see the PR's risks with their files, so that I know what to be careful about. → AC-6, AC-7, AC-8, AC-9, AC-36, AC-52
- US-3: As a reviewer, I want an ordered list of lines to read first, so that I know where to start. → AC-11, AC-12, AC-13, AC-16, AC-36, AC-52
- US-4: As a reviewer, I want to click an item and land on its file, so that I do not search for it. → AC-17, AC-18, AC-19, AC-21, AC-49
- US-5: As a reviewer, I want the brief to stay and tell me when it is outdated, so that I pay for a new one only when I choose to. → AC-22, AC-23, AC-24, AC-25, AC-26
- US-6: As a reviewer, I want the brief to say which facts were missing or cut, so that I know how far to trust it. → AC-27, AC-28, AC-39, AC-40, AC-48
- US-7: As a reviewer, I want the verdict and score of the PR above the summary, so that I see the state of the review at once. → AC-31, AC-32
- US-8: As the owner of the API key, I want one bounded, logged model call per generation and its cost on the card, so that the cost is predictable. → AC-34, AC-35, AC-41, AC-42, AC-43, AC-50, AC-51

## Acceptance criteria (EARS)

Generating:

- AC-1: WHILE the PR has no brief and none is being generated, the system shall show a PR Brief block with a "Generate brief" button on the Overview tab. (observable: client component test)
- AC-2: WHEN the user activates "Generate brief", the system shall show a newly generated brief of the PR on the Overview tab without a page reload. (observable: server integration test with a stubbed model and client component test)
- AC-3: WHILE the first brief of the PR is being generated, the system shall show a skeleton in the PR Brief block. (observable: client component test with a delayed response)
- AC-4: The system shall show the brief's summary in the PR Brief block. (observable: client component test; plus a server test that the instructions ask for what the PR does and why)
- AC-5: The system shall show the Intent and Blast radius blocks inside the PR Brief block, with their existing states and actions, whether or not a brief exists. (observable: client component test with and without a brief, and with Intent missing)

Risk areas:

- AC-6: The system shall show each risk of the brief in Risk areas with its title and the path of every file it names, high severity first, then medium, then low. (observable: client component test)
- AC-7: The system shall show each risk with an icon whose colour and accessible text name its severity. (observable: client component test of the three severities)
- AC-8: WHEN the user expands a risk, the system shall show its explanation. (observable: client component test)
- AC-9: The system shall keep in Risk areas only paths that are PR files or map files, and only risks with at least one such path. (observable: server test with a real, a map-only and an invented path in one risk, and with a risk that has only invented paths)
- AC-10: removed — merged into AC-9.
- AC-36: WHILE Risk areas or Review focus of a brief has no items, the system shall show in that block its message that there is nothing to list. (observable: client component test of both blocks)
- AC-52: IF a risk has an empty title or explanation, or a Review focus item has an empty reason, THEN the system shall leave it out of the brief. Text of only spaces or of characters the database cannot store counts as empty. (observable: server test per field)

Review focus:

- AC-11: The system shall show each Review focus item as file:line with its reason, in the order the model gave. (observable: client component test)
- AC-12: IF a Review focus item in the model's answer names a place that cannot be verified, THEN the system shall leave it out of the brief. A place cannot be verified when its file is neither a PR file nor a map file, when it is a PR file without known changed lines, or when it is only a map file and no caller in that same file has that line. (observable: server test of the three cases, including a line that belongs to a caller in another map file)
- AC-13: IF a Review focus item names a line of a PR file with known changed lines that is not one of its changed lines, THEN the system shall move the item to the nearest changed line of that file, the one with the smaller number when two are equally near. (observable: server test with a line before, between and after the changed ranges, and with equal distances)
- AC-14: removed — merged into AC-12.
- AC-15: removed — merged into AC-12.
- AC-16: IF two Review focus items have the same file and line after AC-13, THEN the system shall keep only the first. (observable: server test)
- AC-37: removed — merged into AC-36.

Moving to Files changed:

- AC-17: WHEN the user activates a Review focus item, or a file path in Risk areas, whose file is in the PR's diff, the system shall open the Files changed tab with that file expanded, including a file or group that is collapsed by default. (observable: client component test from both blocks, with a file in a collapsed group and a file over 200 changed lines, in smart and original order)
- AC-18: WHEN Files changed opens from a Review focus item whose line is in the shown diff, the system shall scroll that line into view below the page's sticky headers. (observable: client component test that the line is the scroll target; the position is checked in a real browser)
- AC-19: WHEN Files changed opens from a risk's file path, or from a Review focus item whose line is not in the shown diff, the system shall scroll the top of that file into view below the page's sticky headers. (observable: client component test of both cases that the file is the scroll target; the position is checked in a real browser)
- AC-20: removed — merged into AC-17 and AC-19.
- AC-49: WHEN Files changed opens from a Review focus item or a risk whose file is in the PR's diff, the system shall outline that file. (observable: client component test that only the target file is marked)
- AC-21: IF the file of an activated Review focus item or risk is not in the PR's diff, THEN the system shall open the Files changed tab with the message "File not in this PR's diff". (observable: client component test with a map-only file)

Keeping and refreshing:

- AC-22: WHEN the user opens or reloads the Overview tab of a PR that has a brief, the system shall show the stored brief without a model call. (observable: server integration test that counts model calls, and client component test)
- AC-23: WHEN the user activates the refresh button of a brief, the system shall generate a new brief that replaces the stored one. (observable: server integration test and client component test)
- AC-24: WHILE a brief is being regenerated, the system shall keep the previous brief on screen with its refresh button unavailable and showing progress. (observable: client component test with a delayed response)
- AC-25: WHILE the brief is outdated, the system shall show it with an "outdated" label on the Overview tab. (observable: server integration test and client component test; including a PR whose brief was current, that got a new commit on GitHub, and whose page is then opened without opening the PR list first)
- AC-26: WHEN a brief is saved, the system shall save with it the one commit from which all PR file facts of that brief came, or, only in the case of EC-23, where that commit is not known, the head commit. (observable: server integration tests: a new head commit stored during generation leaves the finished brief with the earlier commit and outdated; a PR page load that refreshes the files during generation never gives the model an empty or mixed file list; files loaded at a commit newer than the one the PR list last saw give the brief that newer commit)

What was missing:

- AC-27: IF the PR has no stored Intent made for the brief's commit, THEN the system shall state in the generated brief that Intent was missing, or that the one used was made for another commit. (observable: server integration test of both cases, checking that the brief is generated and that the Intent of another commit is in the model input; and client component test)
- AC-28: IF the Blast radius map used for a brief is missing or incomplete, THEN the system shall state in the generated brief which of the two it was. (observable: server integration test with a degraded empty map, a degraded map with callers and a complete map without callers, the last giving no such statement; and client component test)
- AC-38: removed — merged into AC-27.
- AC-39: IF the reviewing agents have no effective documents for the PR's repository, THEN the system shall state in the generated brief that no project documents were used, with one of two reasons: no existing agent has a stored review of this PR (also when the agent that reviewed it was deleted), or the agents that reviewed it have no documents attached. (observable: server integration test with no run, only a failed run, a deleted reviewing agent and a reviewing agent without documents; and client component test of both reasons)
- AC-40: IF a fact was shortened or left out to keep the budget of NFR-1, THEN the system shall name in the brief what was cut: a document by its path, the description or Intent by name, and callers, line ranges, files and symbols by how many. (observable: server test for each kind of cut, and client component test)
- AC-48: IF an effective document of a reviewing agent is unusable when a brief is generated, THEN the system shall generate the brief without it and name it in the brief by its path as left out. (observable: server integration test with a deleted document and with a repository that is not cloned, and client component test)

Errors:

- AC-29: IF a generation fails, THEN the system shall show an error with its reason and a Retry action in the PR Brief block; the reasons are a missing API key, an unavailable provider, an invalid model answer (one with an empty summary included), the time limit, too many requests and a brief that could not be saved. (observable: server integration test per reason and client component test)
- AC-30: IF a generation fails, THEN the system shall keep the previously stored brief unchanged. (observable: server integration test)
- AC-33: IF the stored brief cannot be loaded, THEN the system shall show an error with a Retry action in the PR Brief block in place of the "Generate brief" button. (observable: client component test)

Verdict banner:

- AC-31: WHILE the PR has a brief and at least one latest scored review, the system shall show above the summary the verdict, PR score, agent name, findings count and blockers count of the latest scored review with the lowest score, or of the newest of them when scores are equal. (observable: client component test with several agents, an older worse review of the same agent, an agent whose latest review has no score next to one with a score, and equal scores)
- AC-32: WHILE the PR has a brief and no latest scored review, the system shall show the summary and the refresh button without a verdict or score. (observable: client component test with no review, and with an agent whose latest review has no score but whose older one has)

The model call:

- AC-34: WHEN a brief is generated, the system shall ask the model for an answer exactly once, with no second call to repair an invalid answer. Automatic resends of that same call after a network, 429 or 5xx error are allowed. (observable: server test with a stubbed provider that gives a valid and an invalid answer and counts one call in each case)
- AC-35: The system shall generate briefs with the provider and model chosen for "Risk Brief" in Settings. (observable: server integration test with the default and a changed setting)
- AC-41: The system shall give the model only these facts: PR title and description, stored Intent, Blast radius summary with changed symbol names and callers' file:line, per PR file its path, role group, added and deleted counts and changed line ranges, and the brief documents. (observable: server test of the whole model input, with unique strings planted in a hunk body, a finding and a document of an agent that did not review the PR, none of which is in it)
- AC-42: WHEN the model call of a generation ends, the system shall write one server log record for that call with its outcome, provider, model and duration, plus input tokens, output tokens and cost when they are known. (observable: server test that finds exactly one such record per generation, for a success and a failure; the record does not claim how many times the call was resent)
- AC-43: IF a generation is requested for a PR while another one for it is running, THEN the system shall refuse it with the message "A brief for this PR is already being generated", without a model call. (observable: server integration test with two parallel requests that counts one model call, and client component test of the message)
- AC-50: The system shall show in the PR Brief block the cost, input tokens and output tokens of the call that made the shown brief. (observable: client component test, including after a reload)
- AC-51: IF the cost or a token count of the shown brief is not known, THEN the system shall show "not reported" in its place, never 0. (observable: server test with a provider answer without usage data, and client component test per value)

Safety and access:

- AC-44: The system shall pass every fact of AC-41 to the model as delimited data, with an instruction not to follow instructions found in it. (observable: server test with a PR description, a file path and a document that contain the closing delimiter; it passes when the input has exactly one opening and one closing delimiter per fact, and the planted one appears only in a changed form inside its own fact)
- AC-45: The system shall show the summary, risk titles, explanations, reasons and paths of a brief as plain text. (observable: client component test with HTML and a Markdown link in each)
- AC-46: IF the PR in a request to read or generate a brief does not belong to the user's workspace, THEN the system shall answer with a not-found error. (observable: server integration test for both requests)

Layout:

- AC-47: The system shall lay out the PR Brief block as in the design: verdict, summary, score and cost on top, Intent with Risk areas beside Blast radius, Review focus below at full width. (observable: manual — compare the running app with the design, including long paths and long reasons that must wrap inside their block)

### Traceability

| AC | Story | Edge cases | NFR |
|---|---|---|---|
| AC-1 | US-1 | EC-16 | NFR-5, NFR-6 |
| AC-2 | US-1 | EC-1, EC-15 | NFR-2, NFR-5 |
| AC-3 | US-1 | — | — |
| AC-4 | US-1 | EC-14 | — |
| AC-5 | US-1 | EC-2 | — |
| AC-6 | US-2 | EC-14 | NFR-3, NFR-6 |
| AC-7 | US-2 | — | NFR-5 |
| AC-8 | US-2 | — | NFR-5 |
| AC-9 | US-2 | EC-3, EC-4, EC-7 | — |
| AC-10 | removed | — | — |
| AC-11 | US-3 | EC-14 | NFR-3, NFR-6 |
| AC-12 | US-3 | EC-3, EC-4, EC-7, EC-8 | — |
| AC-13 | US-3 | EC-5, EC-6 | — |
| AC-14 | removed | — | — |
| AC-15 | removed | — | — |
| AC-16 | US-3 | EC-5 | — |
| AC-17 | US-4 | EC-7, EC-9 | NFR-5 |
| AC-18 | US-4 | EC-9 | — |
| AC-19 | US-4 | EC-7, EC-10 | — |
| AC-20 | removed | — | — |
| AC-21 | US-4 | EC-8, EC-10 | NFR-6 |
| AC-22 | US-5 | EC-16 | — |
| AC-23 | US-5 | — | NFR-5, NFR-7 |
| AC-24 | US-5 | — | — |
| AC-25 | US-5 | EC-11, EC-12 | NFR-6 |
| AC-26 | US-5 | EC-11, EC-12, EC-23 | — |
| AC-27 | US-6 | EC-2 | NFR-6 |
| AC-28 | US-6 | EC-2 | NFR-6 |
| AC-29 | US-1 | EC-13, EC-15 | NFR-2, NFR-4, NFR-6, NFR-7 |
| AC-30 | US-1 | EC-13 | — |
| AC-31 | US-7 | EC-17 | — |
| AC-32 | US-7 | EC-17 | — |
| AC-33 | US-1 | EC-16 | NFR-6 |
| AC-34 | US-8 | EC-13 | — |
| AC-35 | US-8 | — | — |
| AC-36 | US-2, US-3 | EC-1, EC-3, EC-7 | NFR-6 |
| AC-37 | removed | — | — |
| AC-38 | removed | — | — |
| AC-39 | US-6 | EC-18 | NFR-6 |
| AC-40 | US-6 | EC-19 | NFR-1, NFR-6 |
| AC-41 | US-8 | EC-18 | NFR-1 |
| AC-42 | US-8 | EC-13 | NFR-4 |
| AC-43 | US-8 | EC-20, EC-24 | NFR-2, NFR-6 |
| AC-44 | — | EC-21 | NFR-8 |
| AC-45 | — | EC-21 | NFR-8 |
| AC-46 | — | — | NFR-9 |
| AC-47 | US-1 | EC-14 | — |
| AC-48 | US-6 | EC-22 | NFR-6 |
| AC-49 | US-4 | EC-9 | — |
| AC-50 | US-8 | EC-25 | NFR-6 |
| AC-51 | US-8 | EC-25 | NFR-6 |
| AC-52 | US-2, US-3 | EC-15 | — |

## Edge cases

- EC-1: The PR has no changed files: the brief is generated from the other facts, and Risk areas and Review focus show their empty messages. → AC-2, AC-36
- EC-2: Intent is missing or made for another commit, or the Blast radius map is missing or incomplete: the brief is generated anyway and says so, and the block itself keeps its own Compute, Recompute or Resync action. An incomplete map is used as it is. → AC-5, AC-27, AC-28
- EC-3: The model names only invented files: the brief is saved with its summary and empty lists. → AC-9, AC-12, AC-36
- EC-4: The PR has more files than DevDigest loads: the files that are not loaded are not PR files, so an item naming one is left out. → AC-9, AC-12
- EC-5: Two items of one file move to the same nearest line: the first stays. → AC-13, AC-16
- EC-6: The file only deletes lines: its changed lines are the deleted ones, with the numbers Files changed shows for them. → AC-13
- EC-7: The file has no diff text (binary, too large, demo data): it can be in Risk areas but not in Review focus, and a click on it opens the file with its existing "no diff" text. → AC-9, AC-12, AC-17, AC-19, AC-36
- EC-8: The file is only in the Blast radius map: its line comes from the indexed commit, not from the PR, and a click shows the "not in diff" message. → AC-12, AC-21
- EC-9: The target is in a collapsed group, is a collapsed large file, or Files changed is still loading: the jump finishes once the diff is shown. → AC-17, AC-18, AC-49
- EC-10: The brief is outdated and its line or file is no longer in the diff: the click goes to the top of the file, or shows the message. → AC-19, AC-21
- EC-11: A commit is pushed while a brief is being generated: the brief is saved for the commit it was made from. It is shown as outdated once DevDigest has seen the new commit, at the latest when the PR page is next opened with GitHub reachable. → AC-25, AC-26
- EC-12: GitHub cannot be reached: a brief is made from the files already loaded and saved with their commit, and the last head commit seen decides whether it is outdated. → AC-25, AC-26
- EC-13: The provider or the database fails midway, or the answer is invalid or cut off: nothing is saved, the previous brief stays and the user can retry. → AC-29, AC-30, AC-34, AC-42
- EC-14: Very long summary, title, reason or path: it is shown in full and wraps inside its block. → AC-4, AC-6, AC-11, AC-47
- EC-15: The model's text holds characters the database cannot store (a null character, half of an emoji): they are removed and the brief is saved. When nothing is left, a summary makes the answer invalid, and any other field drops its item. → AC-2, AC-29, AC-52
- EC-16: The stored brief is still loading or fails to load: the "Generate brief" button is not offered, so an existing brief is not paid for twice. → AC-1, AC-22, AC-33
- EC-17: Several agents reviewed the PR, reviews were deleted, or a new review finished after the brief: the banner follows the reviews stored now, while the summary stays that of the brief. → AC-31, AC-32
- EC-18: A reviewing agent was deleted, or its documents changed after its review: a deleted agent gives no documents, and the others give the ones they have now. → AC-39, AC-41
- EC-19: The facts exceed the budget: they are cut in the order of NFR-1 and named in the brief. → AC-40
- EC-20: Two tabs, or a reload during a generation, lead to a second request for the same PR. → AC-43
- EC-21: The PR text or a document tries to steer the model: it is passed as data, paths and lines are checked, and the result is shown as plain text. The wording of a summary or reason can still be influenced. → AC-44, AC-45
- EC-22: A document of a reviewing agent was deleted, grew too large, or the repository is not cloned: the brief is generated without it and names it. → AC-48
- EC-23: The commit of the loaded files is not known, because they were loaded before this feature existed, and GitHub cannot be reached: the brief is saved with the last head commit seen. → AC-26
- EC-24: The server restarts during a generation: nothing is saved, and the PR does not stay blocked; a new request is accepted at the latest when the time limit of NFR-2 has passed since the interrupted one started. → AC-43
- EC-25: The provider returns no usage data, or the model has no known price: the brief is saved, and only the unknown values are marked. → AC-50, AC-51

## Non-functional requirements

- NFR-1: The whole model input — instructions, answer format and facts — is ≤ 8,000 tokens for any PR, counted before sending with the cl100k_base encoding, or as 1 token per byte of its UTF-8 text, which cannot undercount that encoding, when it cannot be loaded. Very long unbroken runs of characters may always be counted by that upper bound, because counting them exactly can block the server. The PR title is sent up to its first 256 characters, GitHub's own limit as far as known; a longer one is cut there, which the brief does not mention. Other facts are cut in this order until it fits: brief documents from the last one; the PR description from its end; Blast radius callers from the last one; changed line ranges, then whole PR files, starting with the files with the fewest changed lines; changed symbols from the last one; Intent as a whole. The rest — instructions, answer format, PR title and the counts of the Blast radius summary — fits by itself. (observable: server test that counts the tokens of the whole input with each fact oversized in turn and with all of them oversized at once, with and without the encoding loaded, with non-Latin text, a long unbroken run and a title over 256 characters)
- NFR-2: A generation ends with a brief or an error within 90 s of the request, automatic resends included; an answer that arrives later is not saved. (observable: server test with a stubbed model that answers after the limit)
- NFR-3: A brief has at most 6 risks and 8 Review focus items. The limits apply after AC-6, AC-9, AC-12, AC-13, AC-16 and AC-52, and extra ones are dropped from the end of the shown order. (observable: server test with an answer over both limits, where a high risk comes last and an invented file comes first)
- NFR-4: 0 characters of model input or model answer in the server log and in error responses of the brief, apart from counts and the paths of PR files, map files and brief documents. A path the model invented is not logged; only the number of dropped items is. (observable: server test with unique strings planted in the PR description, a document, an invented path and an invalid answer, searched for in both, including a failed save)
- NFR-5: WCAG 2.1 AA for keyboard use: 100% of generate, refresh, retry, expand and jump actions work without a pointer and have an accessible name. (observable: client component tests by role and name, plus one keyboard pass)
- NFR-6: 0 hard-coded user-facing strings in the new or changed UI; the labels of the brief's blocks come from its own translation messages. (observable: code review and component tests under the app's translation provider)
- NFR-7: ≤ 10 generation requests per minute from one client, as for Intent; more are refused without a model call. (observable: server test with 11 requests)
- NFR-8: 0 untrusted facts of a brief reach the model without delimiters, and 0 model texts of a brief are rendered as HTML or Markdown. (observable: the tests of AC-44 and AC-45)
- NFR-9: 0 briefs can be read or generated across workspaces. (observable: the test of AC-46)

## Inputs and provenance

| Input | Comes from | Handed over |
|---|---|---|
| Generate, refresh, retry, item clicks | user | client → server; clicks stay in the client |
| PR title, description, files, counts, changed line ranges | GitHub, saved in the database | server → LLM; server → client |
| Head commit | GitHub, saved in the database | server → client; not sent to the LLM |
| Intent | database; written earlier by an LLM or by rules | server → LLM; server → client |
| Blast radius map | code index of the repository | server → LLM; server → client |
| Role group of each file | server, from file paths | server → LLM |
| Brief documents | repository files, default branch, local clone | server → LLM |
| Summary, risks, Review focus | LLM | server checks and stores them → client |
| Cost and token counts | LLM provider, or the server's price list for the cost | server stores them → client and log |
| Verdict, score, findings | database, from review runs | server → client |

```mermaid
sequenceDiagram
  actor U as Reviewer
  participant C as client
  participant S as server
  participant D as database and clone
  participant G as GitHub
  participant L as LLM
  U->>C: Open the PR page
  C->>S: Load the PR
  S->>G: Head commit and files
  G-->>S: Current state, or unreachable
  S->>D: Keep head commit, and files with their commit
  C->>S: Read brief
  S->>D: Stored brief and head commit
  S-->>C: Brief or none, outdated or not
  U->>C: Generate or refresh
  C->>S: Generate brief
  S->>D: Collect facts, files of one commit
  S->>S: Cut facts to the budget
  S->>L: One call, facts without code
  alt valid answer
    L-->>S: Summary, risks, review focus
    S->>S: Drop unknown files, correct lines
    S->>D: Save brief with the commit of its files
    S-->>C: New brief
  else error, invalid answer or time limit
    S-->>C: Reason, previous brief kept
  end
  U->>C: Click a Review focus item
  C->>C: Files changed, at the file and line
```

### Contracts

- **Read brief** (client → server): the PR, required. Answer: the brief, required, null when there is none; outdated, required, yes or no, "no" when there is no brief.
- **Generate brief** (client → server): the PR, required; no other input. Answer: the same shape as Read brief, with the new brief.
- **Brief** (server → client):
  - summary: text, required, not empty;
  - risks: ordered list, required, may be empty, limit of NFR-3. Each has the fields of the existing shared Risk shape, all required: kind, title and explanation, both not empty, severity (high, medium or low) and file paths, at least one;
  - review focus: ordered list, required, may be empty, limit of NFR-3. Each has file path, line (a whole number from 1) and reason (not empty), all required;
  - notes on missing facts: list, required, may be empty. Each has what it is about (Intent, Blast radius, documents, description, callers, files, line ranges or symbols) and what happened (missing, incomplete, made for another commit, no stored review, no documents attached, shortened, left out for the budget, or left out as unusable), both required; a document path, only when the note is about one document; and a count, only for callers, files, line ranges and symbols;
  - commit, model and generation time: required;
  - cost in US dollars, input tokens and output tokens: each required, null when not known.
- **Model answer** (LLM → server): summary, risks and review focus as above, before the checks of AC-9, AC-12, AC-13, AC-16 and AC-52. An answer that misses a field, has a field of the wrong type or has an empty summary is invalid. Too many items, empty texts in items, items without paths and unknown paths are not invalid; NFR-3 and those ACs apply.
- **Error** (server → client): the existing error shape, without any text of the model's answer. Its reasons are those of AC-29, a generation already running (AC-43), and not found (AC-46).
- The existing shared PR Brief shape does not fit: it requires Intent and Blast radius and has no summary or review focus. Intent, Blast radius, reviews and PR details keep their existing contracts.

## Untrusted inputs

- PR title, description and file paths (GitHub) → LLM prompt, UI. Delimited as data (AC-44), shown as plain text.
- Intent text (written by an LLM from PR content) → LLM prompt, UI. Same handling.
- Symbol names and paths from the code index (repository content) → LLM prompt, UI. Same handling.
- Text and paths of brief documents (repository files) → LLM prompt; paths also → stored brief and UI. Read under the document rules of SPEC-01 and SPEC-02.
- The model's answer → database and UI. Checked against the contract, then its files and lines against the PR and the map (AC-9, AC-12, AC-13), then shown as plain text (AC-45). Its raw text does not go to logs or error responses (NFR-4).
- Error messages of the LLM provider → replaced for the user by a reason of AC-29.

## Open questions

No open questions.

Decided by the user:

- One spec with all P3 wishes of the request.
- The banner shows the lowest score among the latest reviews of each agent, as the PR list does, not the last review to finish (AC-31).
- Line numbers come from changed line ranges, changed symbols and callers; findings are not sent (AC-41).
- Only documents of agents that have already reviewed the PR are used (AC-39, AC-41).
- Only a new head commit makes a brief outdated, and it is regenerated by hand (AC-25).
- A second request during a generation is refused (AC-43).
- 90 s per generation, 6 risks, 8 Review focus items (NFR-2, NFR-3).
- Cost and token counts are on the card (AC-50); there is no GitHub link in the "not in diff" message (Non-goals).

Defaults taken, not confirmed by the user; approving the spec confirms them:

- Default taken: a wrong line in a PR file moves to the nearest changed line; the item is not dropped (AC-13).
- Default taken: the budget is 8,000 input tokens for the whole input, instructions included, counted as in NFR-1; documents are cut first and each shortened or omitted one is named (AC-40, NFR-1).
- Default taken: after the documents, the description, then the callers, line ranges, whole files, symbols and at last Intent are cut (NFR-1).
- Default taken: Generate never computes Intent; the brief says it is missing or was made for another commit (AC-27).
- Default taken: one model call with no repair round; an invalid answer is an error with Retry and the previous brief stays; automatic resends after network, 429 and 5xx errors are allowed (AC-29, AC-30, AC-34).
- Default taken: the linked issue's text is not sent, because Intent is already built from it (Non-goals).
- Default taken: an agent "has reviewed" the PR when it has a stored review of it; its documents are those attached now, not those of the past run (Terms, AC-39, EC-18).
- Default taken: risks are ordered by severity, and a risk names files without lines, although the design shows line ranges (AC-6, Non-goals).
- Default taken: the skeleton is only for the first generation; during a refresh the previous brief stays visible (AC-3, AC-24).
- Default taken: at most 10 generations per minute, the same as Intent (NFR-7).
- Default taken: an empty summary makes the answer an error; a risk or item with an empty text is dropped (AC-29, AC-52).
- Default taken: an unknown cost or token count is shown as "not reported" (AC-51).
- Default taken: a Blast radius map counts as missing only when it is degraded and empty (AC-28).
- Default taken: files loaded before this feature, with GitHub unreachable, count as belonging to the last head commit seen (EC-23).

## Changelog

- 2026-12-22 — NFR-1 — states the 256-character bound of the PR title sent to the model and that a longer one is cut; the spec assumed a bound without naming it.
- 2026-12-22 — NFR-1 — allows the upper bound of 1 token per byte for very long unbroken runs also when the encoding is loaded; counting them exactly can block the server.
- 2026-12-22 — AC-26 — names the EC-23 exception, which it contradicted.
- 2026-12-22 — Terms (Head commit), AC-26, EC-11 — separate a pushed commit from one DevDigest has seen, and define the head commit by the last stored GitHub answer.
- 2026-12-22 — Inputs and provenance — the head commit is not sent to the model, as AC-41 already said.
- 2026-12-22 — AC-39 — the first reason says "no existing agent", so that it is true when the reviewing agent was deleted.
