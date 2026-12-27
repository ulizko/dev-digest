# Spec: Agent Performance — usage, cost and accept rate of all agents
Spec ID: SPEC-06
Status: implemented
Supersedes: none

## Problem and user

A DevDigest user with several review agents can see the statistics of one agent
at a time in its Stats tab (SPEC-05). To decide which agents to keep, tune or
switch off, the user needs them side by side, with the totals and a view of
where the money goes.

This dashboard reads the same stored data as the Stats tab and uses the rules
R-1 to R-8 of [SPEC-05](SPEC-05-agent-stats.md) without changes. In this spec:

- **Period, counted run, excluded run, known and unknown cost, decision, accept
  rate, small sample and last run** mean what R-1 to R-8 say.
- **Totals** apply the same rules to all runs of the workspace in the period, as
  if they belonged to one agent. So the average accept rate is all accepted
  decisions divided by all decisions, not a mean of the agents' rates.
- **Deleted agents** applies the same rules to all runs in the period whose
  agent no longer exists, as if they belonged to one agent.

## Goals / Non-goals

Goals:

- Compare all agents for one period on one page, `/agent-performance`.
- Show the totals and how the cost splits by agent and by model.
- Keep missing data and small samples visible, as in SPEC-05.
- Serve the same numbers from `GET /agents/performance`.

Non-goals:

- Trends, sparklines and comparison with an earlier period.
- Expandable table rows.
- Statistics of skills.
- The cost of intent and PR Brief calls.
- CSV export.
- Reconciling costs with the provider's bill.
- Other pages of the mock's GLOBAL section.
- Changes to the Stats tab or to `GET /agents/:id/stats`.

## User stories

- US-1: As a user, I want to see the totals of all my agents, so that I know how much I use and spend. → AC-2, AC-3, AC-5, AC-6, AC-7, AC-8, AC-9, AC-10, AC-11, AC-12, AC-13
- US-2: As a user, I want to compare and sort agents in one table, so that I can decide which to keep, tune or switch off. → AC-1, AC-3, AC-7, AC-12, AC-13, AC-14, AC-15, AC-16, AC-17, AC-18, AC-31, AC-32, AC-33, AC-34, AC-35, AC-36, AC-37
- US-3: As a user, I want to see the cost by agent and by model, so that I know where the money goes. → AC-3, AC-4, AC-12, AC-13, AC-19, AC-38
- US-4: As a user, I want to choose and share the period, so that I look at the runs that matter. → AC-18, AC-20, AC-21, AC-22, AC-23, AC-24
- US-5: As a user, I want to tell "loading", "no runs" and "failed to load" apart from real numbers, so that I never act on invented zeros. → AC-15, AC-25, AC-26, AC-27, AC-28, AC-29
- US-6: As a user, I want looking at the dashboard to be free, so that I can do it at any time. → AC-30, AC-36

## Acceptance criteria (EARS)

"The page" is `/agent-performance`.

Numbers:

- AC-1: WHEN `GET /agents/performance` is requested, the system shall return for every existing agent of the workspace the same number of counted runs, number of counted runs with an unknown cost, total cost, average cost, average duration, accepted decisions, all decisions, accept rate and last run as `GET /agents/:id/stats` returns for the same period start and end and the same stored state, where costs are the same when they differ by less than 1e-9 USD. (observable: server integration test that compares both responses, with no data stored in between, for several agents, with runs of every status, at both ends of the period, with unknown costs and durations, with several findings per run, for an agent without runs, and with another workspace's agents absent)
- AC-2: WHEN `GET /agents/performance` is requested, the system shall return totals computed over all runs of the workspace in the period, including those of deleted agents. (observable: server integration test of every total with two agents that have different numbers of decisions, a deleted agent and runs of another workspace, where the accept rate differs from the mean of the agents' rates)
- AC-3: IF deleted agents have at least one counted run in the period, THEN the system shall return their runs as one "Deleted agents" entry in the agents of `GET /agents/performance`. (observable: server integration test with two deleted agents, and one without counted runs of deleted agents that finds no such entry)
- AC-4: WHEN `GET /agents/performance` is requested, the system shall return the total cost per model stored in the counted runs, with one entry for the counted runs without a stored model. (observable: server integration test with an agent whose model changed, two agents on one model and a run without a model, which checks that the known costs by model and by agent each add up to the total cost with a difference below 1e-9 USD)

Navigation and cards:

- AC-5: The system shall show in the sidebar a GLOBAL section with one item, Agent Performance, that opens the page. (observable: client component test)
- AC-6: WHILE the period has at least one counted run, the system shall show on the page four cards: Total runs, Total cost, Avg accept rate and Most-active agent. (observable: client component test)
- AC-7: WHILE the period has at least one counted run, the system shall show each accept rate on the page, in the Avg accept rate card, the Most-active agent card and the table rows with counted runs, by the rules of SPEC-05 AC-8 to AC-10: with its number of decisions, as "no decisions yet" when there are none, and marked as a small sample from 1 to 9. (observable: client component test of each place with 0, 1, 9 and 10 decisions)
- AC-8: WHILE at least one existing agent has a counted run in the period, the system shall show in the Most-active agent card the name, number of counted runs and accept rate of the existing agent with the most counted runs; when these are equal, of the one with the later last run; when that is equal too, of the one with the lowest id. (observable: client component test, including both ties and "Deleted agents" with the most runs)
- AC-9: IF only deleted agents have counted runs in the period, THEN the system shall show in the Most-active agent card that no existing agent ran. (observable: client component test)
- AC-10: IF at least one counted run has an unknown cost, THEN the system shall show the number of such runs next to the total cost on the page. (observable: client component test)
- AC-11: WHILE the dashboard or the empty state is shown, the system shall show on the page the total number of excluded runs, also when it is 0, in the wording of SPEC-05 AC-3. (observable: client component test with 0, 1 and several)
- AC-12: IF a card, a table row or a breakdown entry covers at least one counted run and its cost or duration is unknown, THEN the system shall show "unknown" on the page in place of that value. (observable: client component test of the Total cost card, a row and an entry of each breakdown, which finds no "$0")
- AC-13: The system shall label the costs in the Total cost card, in the table and in each breakdown as a DevDigest estimate that is not reconciled billing data. (observable: client component test of each place)

Table:

- AC-14: WHILE the period has at least one counted run, the system shall show on the page a table with one row for every existing agent and the columns Agent, Runs, Avg cost, Avg duration, Accept rate, Last run and View. (observable: client component test, including a disabled agent and two agents with the same name)
- AC-15: IF an agent has no counted runs in the period while other runs are counted, THEN the system shall show in its table row 0 runs and "—" for average cost, average duration, accept rate and last run. (observable: client component test)
- AC-16: WHEN the page is opened or reloaded, the system shall order the existing agents in the table by accept rate, highest first: in three groups, those with 10 or more decisions, those with 1 to 9 and those without decisions, and in each group by accept rate from the highest, then by more decisions, more counted runs, name and id. (observable: client component test with a 100% rate on 9 decisions below a 10% rate on 10 decisions, and with ties)
- AC-17: WHILE there is a "Deleted agents" entry, the system shall show it as the last table row without a View action, whatever its values and the applied sorting. (observable: client component test where it has the highest accept rate, and for each sorted column in both directions)
- AC-18: WHEN the user activates View in a table row, the system shall open that agent's Stats tab with the applied period. (observable: client component test of the target address for 1 day, 30 days, a custom range, and 30 days applied by default)
- AC-31: IF a table row covers at least one counted run with an unknown cost, THEN the system shall show the number of such runs next to the average cost in that row. (observable: client component test with 0, 1 and several, including "Deleted agents")
- AC-32: WHEN the user activates the Runs, Avg cost, Avg duration, Accept rate or Last run header of a table that is not sorted by that column, the system shall sort the existing agents by it, highest or latest first. (observable: client component test of each header, by pointer and keyboard)
- AC-33: WHEN the user activates the header of the column the table is sorted by, the system shall reverse the order of the rows that have a value in it. (observable: client component test of each header with a second and a third activation)
- AC-34: WHILE the table is sorted by accept rate, in either direction, the system shall keep the three groups of AC-16 in the same order and apply the direction only inside them; sorting by another column uses no groups and orders equal values by name and id. (observable: client component test of both directions by accept rate and of a small sample above a larger one when sorted by runs)
- AC-35: WHILE the table is sorted by any column, in either direction, the system shall show the existing agents without a value in that column, shown as "—", "unknown" or "no decisions yet", below those with one. (observable: client component test of both directions for each column that can lack a value)
- AC-36: WHEN the user sorts the table, the system shall send no request and leave the page address unchanged. (observable: client component test that counts requests and reads the address)
- AC-37: The system shall state the applied sort column and direction in its table header to assistive technology. (observable: client component test of the sort state of every header, by default and after each activation)

Cost breakdown:

- AC-19: WHILE the period has at least one counted run, the system shall show on the page two donuts, cost by agent and cost by model, each with slices sized by known costs only and a legend that names every entry with counted runs, including "Deleted agents" and "unknown model", and its amount. (observable: client component test of the slice values and the legends, including an entry with an unknown cost that has no slice and an amount below one cent that is not shown as zero)
- AC-38: IF the period has at least one counted run and the sum of the known costs is absent or 0, THEN the system shall show each donut as an empty ring with its legend. (observable: client component test with only unknown costs and with only costs of 0)

Period:

- AC-20: The system shall offer on the page the periods 1 day, 30 days and custom range and keep the applied one in the page address, by the rules of SPEC-05 AC-11 to AC-14. (observable: client component test of the selected period, the default without a period in the address, applying each kind and opening an address with each kind)
- AC-21: WHEN a custom range is applied, the system shall request the dashboard for the moments defined in SPEC-05 AC-16. (observable: client test of the requested start and end in a fixed time zone other than UTC)
- AC-22: IF a custom range has a missing day, or a first day after its last day, THEN the system shall keep the previously applied period and state the reason at the date fields of the page. (observable: client component test of both cases that also finds no new request)
- AC-23: IF the period in the page address is not valid, THEN the system shall apply 30 days with the notice of SPEC-05 AC-18 on the page. (observable: client component test with an unknown period and a reversed range)
- AC-24: WHILE the dashboard or the empty state is shown, the system shall show on the page the period it was computed for, in the form of SPEC-05 AC-19. (observable: client component test in a fixed time zone other than UTC for 30 days and a custom range)

States:

- AC-25: WHILE the dashboard for the applied period is loading, the system shall show on the page a loading state without any statistics, including those of the previous period. (observable: client component test with a delayed response on opening and on a period change)
- AC-26: IF the workspace has no counted runs in the period, with or without agents, THEN the system shall show on the page an empty state, saying that there are no completed runs in this period, in place of the cards, the table and the donuts. (observable: client component test without agents, with agents without runs and with only excluded runs)
- AC-27: IF loading the dashboard fails, THEN the system shall show on the page an error state with a Retry action in place of any statistics. (observable: client component test of a failed first load, a failed period change and a successful Retry)
- AC-28: WHEN the user opens the page, the system shall show statistics computed from the data stored at that moment, not from an earlier visit. (observable: client component test that leaves the page, changes the response and opens it again at once)

Requests:

- AC-29: IF a request to `GET /agents/performance` has a period that SPEC-05 AC-24 rejects, THEN the system shall reject it with a validation error. (observable: server integration test per case of SPEC-05 AC-24)
- AC-30: WHEN the dashboard is opened, reloaded, retried or requested for another period, the system shall start no review run, no model call and no GitHub call. (observable: server integration test that the stored runs are unchanged and that the model and GitHub stubs get no call)

### Traceability

| AC | Story | Edge cases | NFR |
|---|---|---|---|
| AC-1 | US-2 | EC-1, EC-2, EC-3 | NFR-1 |
| AC-2 | US-1 | EC-2, EC-4 | NFR-1 |
| AC-3 | US-1, US-2, US-3 | EC-2, EC-5 | — |
| AC-4 | US-3 | EC-4, EC-6, EC-11 | NFR-1 |
| AC-5 | US-1 | — | NFR-2, NFR-3 |
| AC-6 | US-1 | — | NFR-3 |
| AC-7 | US-1, US-2 | — | NFR-2, NFR-3 |
| AC-8 | US-1 | EC-5 | NFR-3 |
| AC-9 | US-1 | EC-5 | NFR-3 |
| AC-10 | US-1 | EC-7 | NFR-3 |
| AC-11 | US-1 | EC-8 | NFR-3 |
| AC-12 | US-1, US-2, US-3 | EC-7 | NFR-3 |
| AC-13 | US-1, US-2, US-3 | — | NFR-3 |
| AC-14 | US-2 | EC-3, EC-9 | NFR-2, NFR-3 |
| AC-15 | US-2, US-5 | EC-8 | NFR-3 |
| AC-16 | US-2 | EC-9, EC-13 | — |
| AC-17 | US-2 | EC-5 | NFR-3 |
| AC-18 | US-2, US-4 | EC-1, EC-9, EC-10 | NFR-2, NFR-3 |
| AC-19 | US-3 | EC-6, EC-7, EC-11 | NFR-2, NFR-3 |
| AC-20 | US-4 | EC-12 | NFR-2, NFR-3 |
| AC-21 | US-4 | EC-12 | — |
| AC-22 | US-4 | EC-12 | NFR-2, NFR-3 |
| AC-23 | US-4 | EC-12 | NFR-3 |
| AC-24 | US-4 | EC-1, EC-12 | NFR-3 |
| AC-25 | US-5 | EC-12 | NFR-3 |
| AC-26 | US-5 | EC-8 | NFR-3 |
| AC-27 | US-5 | EC-12 | NFR-2, NFR-3 |
| AC-28 | US-5 | EC-12 | NFR-4 |
| AC-29 | US-5 | EC-12 | — |
| AC-30 | US-6 | — | — |
| AC-31 | US-2 | EC-7 | NFR-3 |
| AC-32 | US-2 | EC-13 | NFR-2 |
| AC-33 | US-2 | EC-13 | NFR-2 |
| AC-34 | US-2 | — | — |
| AC-35 | US-2 | EC-7 | — |
| AC-36 | US-2, US-6 | EC-13 | NFR-4 |
| AC-37 | US-2 | — | NFR-2 |
| AC-38 | US-3 | EC-7 | — |

## Edge cases

- EC-1: The user opens View with 1 day or 30 days: the Stats tab ends its period at its own moment of opening, so its numbers can differ from the dashboard by the runs in between. Both show their exact start and end. A custom range covers the same moments in both, but for any period a run or a decision stored between the two requests can change the numbers; they are equal only for the same stored state. → AC-1, AC-18, AC-24
- EC-2: An agent is deleted: its row goes, its runs move to "Deleted agents", and the totals stay the same. → AC-1, AC-2, AC-3
- EC-3: An agent is disabled, or its model, prompt or skills changed within the period: it keeps one row with all its counted runs. → AC-1, AC-14
- EC-4: A run finishes or an agent is deleted while the answer is being computed: all numbers in one answer describe the same stored state, so the agents and the models still add up to the totals. → AC-2, AC-4
- EC-5: "Deleted agents" has the most runs, or the only ones: it counts in the totals but is never the most-active agent. → AC-3, AC-8, AC-9, AC-17
- EC-6: An agent ran with several models: each run's cost goes to the model stored in that run, not to the agent's current model. → AC-4, AC-19
- EC-7: All counted runs of an agent, a model or the whole period have an unknown cost: the entry shows "unknown", not $0, and has no donut slice. A known cost of 0 is shown as $0. When the known costs of the period are absent or add up to 0, both donuts are empty rings with their legends. → AC-10, AC-12, AC-19, AC-31, AC-35, AC-38
- EC-8: An agent has only excluded runs: its row is the one of an agent without counted runs; its excluded runs are in the total number of excluded runs, and its Stats tab shows its own. → AC-11, AC-15, AC-26
- EC-9: Two agents have the same name: each has its own row, and View opens the right one. → AC-14, AC-16, AC-18
- EC-10: An agent is deleted in another tab before View is used: the agent editor shows its existing error state. → AC-18
- EC-11: Shown amounts are rounded, so the legend added up by hand can differ from Total cost by the rounding; the returned amounts add up with a difference below 1e-9 USD. → AC-4, AC-19
- EC-12: Future days, a link opened later or in another time zone, a hand-edited address, data that changes while the page is open, a fast change of period and an unavailable API behave as in SPEC-05 EC-10 to EC-15. → AC-20, AC-21, AC-22, AC-23, AC-24, AC-25, AC-27, AC-28, AC-29
- EC-13: The user sorts the table, then reloads the page or shares its link: the default order applies, because the sorting is not in the address. A change of period keeps the applied sorting. → AC-16, AC-32, AC-33, AC-36

## Non-functional requirements

- NFR-1: `GET /agents/performance` answers in ≤ 1,000 ms p95 for 20 agents with 5,000 runs and 50,000 findings in total in the period, on a local development machine. (observable: timed requests against a database filled with that data)
- NFR-2: WCAG 2.1 AA for the page: 100% of its controls work without a pointer and have an accessible name, each View names its agent, and the small-sample mark, the selected period and the donut entries are not conveyed by colour alone. (observable: client component tests by role and name, plus one keyboard pass)
- NFR-3: 0 hard-coded user-facing strings on the page; all come from the translation messages. (observable: code review and component tests under the app's translation provider)
- NFR-4: ≤ 1 statistics request per opening of the page or change of the applied period, when the first answer succeeds. (observable: client component test that counts requests)

## Inputs and provenance

| Input | Comes from | Handed over |
|---|---|---|
| Period, browser time zone | as in SPEC-05 | client → server |
| Runs: agent, model, run time, status, cost, duration | database, written by review runs | server → client, only as totals |
| Decisions on findings | database, written when the user accepts or dismisses | server → client, only as counts and a rate |
| Agent names | database, written by the user | server → client |

The flow is the one in SPEC-05, with one request to `GET /agents/performance`
and no agent to look up, so it has no not-found answer.

### Contracts

- **Dashboard request** (client → server, `GET /agents/performance`): the period
  fields of the SPEC-05 statistics request, with the same limits and default,
  and no agent id.
- **Agent performance** (server → client). This replaces the shape of the
  existing, unused `AgentPerf` shared contract. Every field is required; "or
  none" means the field is present without a value:
  - period start and period end: the moments actually used;
  - totals: number of counted runs, number of excluded runs, number of counted
    runs with an unknown cost, total cost or none, accepted decisions, all
    decisions, accept rate or none;
  - agents: a list, one entry per existing agent and at most one for "Deleted
    agents":
    - agent id and agent name, both none for "Deleted agents";
    - number of counted runs, number of counted runs with an unknown cost, total
      cost or none, average cost or none, average duration or none, accepted
      decisions, all decisions, accept rate or none, last run or none;
  - cost by model: a list, one entry per model of the counted runs:
    - model, or none for "unknown model";
    - total cost or none.
- Units and limits of each number are those of the SPEC-05 agent statistics.
- The cost by agent is the total cost in the list of agents, and the most-active
  agent follows from that list; neither is a separate field.

## Untrusted inputs

- Period in a request → database query. Checked before use (AC-29).
- Period in the page address, which can come from a link made by someone else →
  the period control, the request and the View links. Only a valid period is
  applied (AC-23).
- Run cost reported by the model provider → totals in the UI, only as a number
  labelled as an estimate (AC-13).
- Agent names and stored model names, which can hold any text → table, cards and
  legends, shown only as plain text.

No text from pull requests, repositories, findings or model answers is returned
or shown by this feature.

## Open questions

None.
