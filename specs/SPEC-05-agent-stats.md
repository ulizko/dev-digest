# Spec: Agent stats — usage, cost and accept rate of one agent
Spec ID: SPEC-05
Status: implemented
Supersedes: none

## Problem and user

A DevDigest user runs several review agents and decides which to keep, tune or
switch off. The facts for that decision are already stored: runs, their cost
and duration, and which findings were accepted or dismissed. Today they can be
seen only one pull request at a time. The user needs them per agent, for a
chosen period, without numbers that look more certain than the data.

This is the first of two features. The second, SPEC-06, is a dashboard over all
agents. **This spec owns the aggregation rules below.** For the same agent and
the same period start and end, SPEC-06 must show the same runs, cost, duration
and accept rate, so it refers to these rules and does not restate them.

Aggregation rules:

- **R-1 Period**: a start and an end moment. The start is included, the end is
  not.
  - *1 day*: the 24 hours that end at the moment of the request.
  - *30 days*: the 30 × 24 hours that end at the moment of the request.
  - *Custom range*: whole calendar days in the browser's time zone. It starts at
    the start of the first day and ends at the start of the calendar day after
    the last day, so the whole last day is in the period.
- **R-2 Run in a period**: a run belongs to the period that contains its stored
  run time, which is when it was started or queued, not when it finished.
- **R-3 Counted run**: a run of the agent in the period with the status `done`.
  The number of runs and everything in R-4 to R-8 are computed over counted runs
  only. Each counted run contributes exactly once to the number of runs, cost
  and duration, however many reviews or findings it has. The failed and
  cancelled runs of the same agent and period are **excluded runs**: only their
  number is reported. Runs that are still running are in neither group.
- **R-4 Cost**: a run's cost is *known* when a cost is stored, including 0, and
  *unknown* otherwise. Total cost is the sum of the known costs. Average cost is
  that sum divided by the number of runs with a known cost. When no counted run
  has a known cost, both are unknown.
- **R-5 Average duration**: the mean stored duration of counted runs that have
  one. When none has one, it is unknown.
- **R-6 Decision**: a finding of a counted run that is accepted or dismissed
  now, whenever that was decided. A finding has at most one decision. Pending
  findings are not decisions.
- **R-7 Accept rate**: accepted decisions divided by all decisions. With no
  decisions there is no rate. With 1 to 9 decisions the rate is a **small
  sample**.
- **R-8 Last run**: the latest run time among counted runs.

## Goals / Non-goals

Goals:

- Show in a Stats tab of the agent editor how often the agent ran, what it cost,
  how long it took and how often its findings were accepted.
- Let the user choose the period and share it as a link.
- Make missing data visible: unknown costs, excluded runs, few or no decisions.
- Serve the same numbers from `GET /agents/:id/stats`.

Non-goals:

- The Agent Performance dashboard and `GET /agents/performance`; that is SPEC-06.
- Trends, charts over time and comparison with an earlier period.
- Statistics of skills.
- The cost of intent and PR Brief calls.
- Reconciling costs with the provider's bill.
- CSV export.
- Dismiss rate, pending findings, number of findings and split by severity.
- Recording the cost of failed or cancelled runs, which is not stored today.

## User stories

- US-1: As a user, I want to see an agent's runs, cost and duration, so that I know what using it costs me. → AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-7
- US-2: As a user, I want to see how often the agent's findings are accepted, so that I can judge whether it is useful. → AC-8, AC-9, AC-10
- US-3: As a user, I want to choose and share the period, so that I look at the runs that matter. → AC-11, AC-12, AC-13, AC-14, AC-15, AC-16, AC-17, AC-18, AC-19
- US-4: As a user, I want to tell "loading", "no runs" and "failed to load" apart from real numbers, so that I never act on invented zeros. → AC-20, AC-21, AC-22, AC-23, AC-24, AC-26
- US-5: As a user, I want looking at statistics to be free, so that I can do it at any time. → AC-25

## Acceptance criteria (EARS)

Runs, cost and duration:

- AC-1: WHEN statistics are requested from `GET /agents/:id/stats`, the system shall compute every value in the response, except the agent id, the period start and end and the number of excluded runs, from the counted runs of that agent, each taken once (R-1, R-2, R-3). (observable: server integration test with runs just before, at and just inside the start, just before and at the end, with every status, and of another agent; and one with a run with 0 findings and a run with 3 findings, with different costs and durations, that checks the number of runs, total and average cost and average duration)
- AC-2: WHILE the period has at least one counted run, the system shall show in the Stats tab the number of counted runs, total cost, average cost, average duration, accept rate and last run. (observable: client component test)
- AC-3: WHILE statistics or the empty state are shown, the system shall show "N failed or cancelled runs not included" in the Stats tab, also when N is 0, where N is the number of excluded runs (R-3). (observable: client component test with 0, 1 and several, plus a server integration test of the number with failed, cancelled and running runs, and failed runs of another agent and outside the period)
- AC-4: WHEN a period has counted runs with and without a known cost, the system shall return a total and an average cost computed from the known costs only (R-4). (observable: server integration test with costs above 0, equal to 0 and unknown)
- AC-5: IF at least one counted run has an unknown cost, THEN the system shall show the number of such runs next to the total cost in the Stats tab. (observable: client component test, plus a server integration test of the number)
- AC-6: IF the period has at least one counted run and average duration, or total and average cost, are unknown, THEN the system shall show "unknown" in the Stats tab in place of each unknown value. (observable: client component test, plus a server integration test where there are counted runs but none has a cost or a duration)
- AC-7: The system shall label every cost in the Stats tab as a DevDigest estimate that is not reconciled billing data. (observable: client component test)

Accept rate:

- AC-8: WHILE the period has at least one decision, the system shall show the accept rate in the Stats tab as a whole percentage together with the accepted number and the number of decisions, for example "75% · 9 of 12 decisions". (observable: client component test, plus a server integration test with accepted, dismissed and pending findings and a decision made after the period)
- AC-9: IF the period has at least one counted run and the counted runs have no decisions, THEN the system shall show "no decisions yet" in the Stats tab in place of the accept rate. (observable: client component test that finds no "0%", plus a server integration test that the accept rate field is present in the response without a value)
- AC-10: WHILE the number of decisions is from 1 to 9, the system shall mark the accept rate in the Stats tab as a small sample. (observable: client component test with 1, 9 and 10 decisions)

Period:

- AC-11: The system shall offer in the Stats tab the periods 1 day, 30 days and custom range, with the applied one marked as selected. (observable: client component test)
- AC-12: WHEN the Stats tab is opened without a period in the page address, the system shall apply 30 days. (observable: client component test)
- AC-13: WHEN the user applies a period, the system shall put it in the page address. (observable: client component test for 1 day, 30 days and a custom range)
- AC-14: WHEN the Stats tab is opened with a valid period in the page address, the system shall apply that period. (observable: client component test for each kind of period)
- AC-15: WHEN the user switches to another agent in the editor's agent list, the system shall keep the applied period. (observable: client component test)
- AC-16: WHEN a custom range is applied, the system shall request statistics from the start of its first day to the start of the calendar day after its last day, in the browser's time zone. (observable: client test of the requested start and end in a fixed time zone other than UTC, with a one-day range and a range over a daylight-saving change, plus a server integration test with such an end where a run in the last millisecond of the last day is counted and a run at the next midnight is not)
- AC-17: IF a custom range has a missing day, or a first day after its last day, THEN the system shall keep the previously applied period and state the reason at the date fields of the Stats tab. (observable: client component test of both cases that also finds no new request)
- AC-18: IF the period in the page address is not valid, THEN the system shall apply 30 days with a short notice in the Stats tab that the period in the address was not valid and 30 days is used. (observable: client component test with an unknown period, a malformed date, a missing day and a reversed range, which also finds no notice for a valid period and for an address without a period (AC-12))
- AC-19: WHILE statistics or the empty state are shown, the system shall show in the Stats tab the period they were computed for, in the browser's time zone: the exact start and end times for 1 day and 30 days, and the chosen first and last day for a custom range, for example "1–5 December". (observable: client component test in a fixed time zone other than UTC for 1 day, 30 days, a custom range of several days and one of a single day, which finds the last chosen day and not the day after it)

States:

- AC-20: WHILE statistics for the applied period are loading, the system shall show a loading state in the Stats tab without any statistics, including those of the previous period or agent. (observable: client component test with a delayed response on opening, on a period change and on an agent change)
- AC-21: IF the period has no counted runs, THEN the system shall show in the Stats tab an empty state, saying that the agent has no completed runs in this period, in place of all the values listed in AC-2. (observable: client component test, including a period with only excluded runs)
- AC-22: IF loading statistics fails, THEN the system shall show in the Stats tab an error state with a Retry action in place of any statistics. (observable: client component test of a failed first load, a failed period change and a successful Retry)
- AC-23: WHEN the user opens the Stats tab, the system shall show statistics computed from the data stored at that moment, not from an earlier visit. (observable: client component test that leaves the tab, changes the response and opens the tab again at once)

Requests and access:

- AC-24: IF a request to `GET /agents/:id/stats` has an unknown period, only one end of a custom range, a malformed moment, a start that is not before the end, or both a named period and a custom range, THEN the system shall reject it with a validation error. (observable: server integration test per case)
- AC-25: WHEN statistics are opened, reloaded, retried or requested for another period, the system shall start no review run, no model call and no GitHub call. (observable: server integration test that the stored runs are unchanged and that the model and GitHub stubs get no call)
- AC-26: IF the agent in a request to `GET /agents/:id/stats` does not exist or belongs to another workspace, THEN the system shall answer with a not-found error. (observable: server integration test of both cases)

### Traceability

| AC | Story | Edge cases | NFR |
|---|---|---|---|
| AC-1 | US-1 | EC-1, EC-2, EC-3, EC-4, EC-7, EC-8, EC-9, EC-16 | NFR-1 |
| AC-2 | US-1 | EC-9 | NFR-2, NFR-3 |
| AC-3 | US-1 | EC-1, EC-2 | NFR-3 |
| AC-4 | US-1 | EC-5 | — |
| AC-5 | US-1 | EC-5 | NFR-3 |
| AC-6 | US-1 | EC-5 | NFR-3 |
| AC-7 | US-1 | — | NFR-3 |
| AC-8 | US-2 | EC-4, EC-6, EC-7 | NFR-3 |
| AC-9 | US-2 | EC-7 | NFR-3 |
| AC-10 | US-2 | — | NFR-2, NFR-3 |
| AC-11 | US-3 | — | NFR-2, NFR-3 |
| AC-12 | US-3 | — | — |
| AC-13 | US-3 | EC-11 | — |
| AC-14 | US-3 | EC-11 | — |
| AC-15 | US-3 | — | — |
| AC-16 | US-3 | EC-10, EC-11 | — |
| AC-17 | US-3 | EC-12 | NFR-2, NFR-3 |
| AC-18 | US-3 | EC-12 | NFR-3 |
| AC-19 | US-3 | EC-10, EC-11, EC-13 | NFR-3 |
| AC-20 | US-4 | EC-14 | NFR-3 |
| AC-21 | US-4 | EC-1, EC-10 | NFR-3 |
| AC-22 | US-4 | EC-15 | NFR-2, NFR-3 |
| AC-23 | US-4 | EC-13 | NFR-4 |
| AC-24 | US-4 | EC-12 | — |
| AC-25 | US-5 | — | — |
| AC-26 | US-4 | EC-8 | — |

## Edge cases

- EC-1: All runs in the period failed or were cancelled: the empty state is shown, with their number. → AC-1, AC-3, AC-21
- EC-2: A run is still running: it is in no number until it ends, then it counts in the period of its run time. A run the user cancelled that still finished and is stored as `done` counts as `done`. → AC-1, AC-3
- EC-3: A failed or cancelled run left findings that the user accepted or dismissed: these decisions are not counted, because the run is not. → AC-1
- EC-4: A run is deleted: its cost and decisions leave the statistics with it. A review or a repository is deleted: its decisions leave, while the run and its cost stay. → AC-1, AC-8
- EC-5: A stored cost of 0 is known and shown as $0; a missing cost is never shown as $0. → AC-4, AC-5, AC-6
- EC-6: A later review reports the same problem again: it is a separate finding with its own decision, so both can count. → AC-8
- EC-7: The user changes a decision from accepted to dismissed: only the current one counts. Findings that belong to no stored run count for no agent. → AC-1, AC-8, AC-9
- EC-8: The agent is deleted: its statistics are no longer available, and its old runs move to no other agent. → AC-1, AC-26
- EC-9: The agent's model, prompt or skills changed within the period, or the agent is disabled: all its counted runs are still in the same numbers. → AC-1, AC-2
- EC-10: A custom range has days in the future: they are accepted and add no runs; a range entirely in the future gives the empty state. → AC-16, AC-19, AC-21
- EC-11: A shared link is opened later or in another time zone: 1 day and 30 days end at the moment of opening, and a custom range means the same calendar days in the opener's time zone, so the numbers can differ. For 1 day and 30 days the shown start and end times make this visible; a custom range shows the same days to both users. → AC-13, AC-14, AC-16, AC-19
- EC-12: The user edits the page address by hand into something invalid: the tab applies 30 days, says so in a notice and never sends the invalid period. A direct request with it is rejected. → AC-17, AC-18, AC-24
- EC-13: A run finishes, or a finding is decided in another tab, while the Stats tab stays open: the numbers stay as loaded, for the shown period, until the tab is opened again, reloaded or given another period. → AC-19, AC-23
- EC-14: The user changes the period or the agent faster than answers arrive: only the answer for the last choice is shown. → AC-20
- EC-15: The API or the database is unavailable: the error state is shown, not zeros and not earlier numbers. → AC-22
- EC-16: A counted run has no findings, several findings or more than one review: it still adds one run, its cost once and its duration once. → AC-1

## Non-functional requirements

- NFR-1: `GET /agents/:id/stats` answers in ≤ 500 ms p95 for an agent with 1,000 runs and 10,000 findings in the period, on a local development machine. (observable: timed requests against a database filled with that data)
- NFR-2: WCAG 2.1 AA for the Stats tab: 100% of its controls work without a pointer and have an accessible name, and the selected period and the small-sample mark are not conveyed by colour alone. (observable: client component tests by role and name, plus one keyboard pass)
- NFR-3: 0 hard-coded user-facing strings in the Stats tab; all come from the translation messages. (observable: code review and component tests under the app's translation provider)
- NFR-4: ≤ 1 statistics request per opening of the tab or change of the applied period, when the first answer succeeds. (observable: client component test that counts requests)

## Inputs and provenance

| Input | Comes from | Handed over |
|---|---|---|
| Agent | user, by opening it in the editor | client → server |
| Period | user, or the page address | client → server |
| Browser time zone | user's browser | used in the client to turn days into moments |
| Runs: run time, status, cost, duration | database, written by review runs; the cost comes from the model provider or a price table | server → client, only as totals |
| Decisions on findings | database, written when the user accepts or dismisses | server → client, only as counts and a rate |

```mermaid
sequenceDiagram
  participant U as User
  participant C as client
  participant S as server
  participant D as Database
  U->>C: Open Stats or apply a period
  C->>C: Put the period in the page address
  C->>S: GET /agents/:id/stats with the period
  alt invalid period
    S-->>C: Validation error
  else unknown agent
    S-->>C: Not-found error
  else valid
    S->>D: Read runs and decisions
    D-->>S: Stored data
    S-->>C: Agent statistics
  end
  C-->>U: Statistics, empty state, or error with Retry
```

### Contracts

- **Statistics request** (client → server, `GET /agents/:id/stats`):
  - agent id, required;
  - named period, optional: 1 day or 30 days;
  - start and end moments of a custom range, optional, only together and only
    without a named period; each is a date and time with a time-zone offset,
    with the start before the end;
  - with none of them, the period is 30 days.
- **Agent statistics** (server → client). This replaces the shape of the
  existing, unused `AgentStats` shared contract. Every field is required;
  "or none" means the field is present without a value:
  - agent id;
  - period start and period end: the moments actually used;
  - number of counted runs: whole number, 0 or more;
  - number of excluded runs: whole number, 0 or more;
  - number of counted runs with an unknown cost: whole number, from 0 to the
    number of counted runs;
  - total cost and average cost: US dollars, not rounded, or none;
  - average duration: milliseconds, or none;
  - accepted decisions and all decisions: whole numbers, 0 or more, the first
    not above the second;
  - accept rate: from 0 to 1, not rounded, or none when there are no decisions;
  - last run: a moment, or none when there are no counted runs.
- The small-sample mark follows from the number of decisions (R-7) and is not a
  separate field.
- The existing, unused `AgentPerf` contract is left to SPEC-06.

## Untrusted inputs

- Agent id and period in a request → database query. Checked before use
  (AC-24, AC-26).
- Period in the page address, which can come from a link made by someone else →
  the period control and the request. Only a valid period is applied (AC-18).
- Run cost reported by the model provider → totals in the UI. It is handled and
  shown only as a number, labelled as an estimate (AC-7).

No text from pull requests, repositories, findings or model answers is returned
or shown by this feature.

## Open questions

None.
