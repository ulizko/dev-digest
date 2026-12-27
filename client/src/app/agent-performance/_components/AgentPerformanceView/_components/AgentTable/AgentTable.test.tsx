import { afterEach, describe, expect, it } from "vitest";
import React from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import type { AgentPerfRow } from "@devdigest/shared";
import type { Period } from "@/components/agent-stats";
import { IntlProvider } from "@/test/intl";
import { AgentTable } from "./AgentTable";
import { DEFAULT_SORT, nextSort } from "./helpers";

afterEach(cleanup);

const row = (id: string, patch: Partial<AgentPerfRow> = {}): AgentPerfRow => ({
  agent_id: id,
  agent_name: id,
  runs: 1,
  unknown_cost_runs: 0,
  total_cost_usd: 0.1,
  avg_cost_usd: 0.1,
  avg_duration_ms: 1000,
  accepted: 0,
  decisions: 0,
  accept_rate: null,
  last_run_at: "2026-12-20T15:00:00.000Z",
  ...patch,
});
const rated = (id: string, accepted: number, decisions: number, patch: Partial<AgentPerfRow> = {}) =>
  row(id, { accepted, decisions, accept_rate: decisions ? accepted / decisions : null, ...patch });
const idle = (id: string) =>
  row(id, { runs: 0, total_cost_usd: null, avg_cost_usd: null, avg_duration_ms: null, last_run_at: null });
const deleted = (patch: Partial<AgentPerfRow> = {}) => rated("gone", 20, 20, { agent_id: null, agent_name: null, runs: 99, ...patch });

function Harness({ agents, period }: { agents: AgentPerfRow[]; period: Period }) {
  const [sort, setSort] = React.useState(DEFAULT_SORT);
  return <AgentTable agents={agents} period={period} sort={sort} onSort={(column) => setSort(nextSort(sort, column))} />;
}
const show = (agents: AgentPerfRow[], period: Period = "30d") =>
  render(
    <IntlProvider>
      <Harness agents={agents} period={period} />
    </IntlProvider>,
  );
const bodyRows = () => screen.getAllByRole("row").slice(1);
const names = () => bodyRows().map((r) => within(r).getAllByRole("cell")[0]!.textContent);
const cells = (name: string) =>
  within(bodyRows().find((r) => r.textContent!.startsWith(name))!)
    .getAllByRole("cell")
    .map((c) => c.textContent);
const header = (name: string) => screen.getByRole("columnheader", { name });
const sortBy = (name: string, init?: object) => fireEvent.click(within(header(name)).getByRole("button"), init);
const HEADERS = ["Runs", "Avg cost", "Avg duration", "Accept rate", "Last run"];

describe("AgentTable rows", () => {
  it("shows every agent with its values and the estimate label (SPEC-06 AC-7, AC-13, AC-14)", () => {
    show([rated("alpha", 9, 12, { runs: 3, avg_cost_usd: 0.03, avg_duration_ms: 12_340 }), idle("off")]);
    expect(screen.getAllByRole("columnheader").map((h) => h.textContent)).toEqual([
      "Agent", "Runs", "Avg cost", "Avg duration", "Accept rate", "Last run", "View",
    ]);
    expect(cells("alpha").slice(0, 5)).toEqual(["alpha", "3", "$0.030", "12.3 sec", "75%9 of 12 decisions"]);
    expect(cells("alpha")[5]).toMatch(/^Dec 20, 2026/);
    expect(screen.getByText("DevDigest estimate, not reconciled billing data")).toBeInTheDocument();
  });

  it.each([
    [0, 0, "no decisions yet"],
    [1, 1, "100%1 of 1 decisionSmall sample"],
    [9, 9, "100%9 of 9 decisionsSmall sample"],
    [1, 10, "10%1 of 10 decisions"],
  ])("shows a rate of %i of %i by the rules of SPEC-05 (AC-7)", (accepted, decisions, text) => {
    show([rated("a", accepted, decisions)]);
    expect(cells("a")[4]).toBe(text);
  });

  it("shows 0 runs and dashes for an agent without counted runs (AC-15)", () => {
    show([idle("idle"), row("busy")]);
    expect(cells("idle").slice(1, 6)).toEqual(["0", "—", "—", "—", "—"]);
  });

  it("shows unknown values as unknown and counts the runs behind them (AC-12, AC-31)", () => {
    show([
      row("dark", { runs: 2, unknown_cost_runs: 2, total_cost_usd: null, avg_cost_usd: null, avg_duration_ms: null }),
      row("half", { runs: 2, unknown_cost_runs: 1 }),
      deleted({ unknown_cost_runs: 3 }),
    ]);
    expect(cells("dark").slice(2, 4)).toEqual(["unknown2 runs with an unknown cost not included", "unknown"]);
    expect(cells("half")[2]).toBe("$0.1001 run with an unknown cost not included");
    expect(cells("Deleted agents")[2]).toBe("$0.1003 runs with an unknown cost not included");
    expect(screen.queryByText("$0")).toBeNull();
  });

  it.each<[Period, string]>([
    ["1d", "period=1d"],
    ["30d", "period=30d"],
    [{ from: "2026-12-01", to: "2026-12-05" }, "from=2026-12-01&to=2026-12-05"],
  ])("opens the Stats tab of the right agent with the same period: %j (AC-14, AC-18, EC-9)", (period, query) => {
    show([row("a1", { agent_name: "Twin" }), row("a2", { agent_name: "Twin" }), deleted()], period);
    const links = screen.getAllByRole("link", { name: "View Twin" });
    expect(links.map((l) => l.getAttribute("href"))).toEqual([`/agents/a1?tab=stats&${query}`, `/agents/a2?tab=stats&${query}`]);
    expect(within(bodyRows()[2]!).queryByRole("link")).toBeNull();
  });
});

describe("AgentTable sorting", () => {
  it("orders by accept rate in groups of decisions, with ties (AC-16, AC-17)", () => {
    show([
      deleted(),
      row("none-b"),
      row("none-a"),
      row("none-many", { runs: 5 }),
      rated("small-100", 9, 9),
      rated("big-10", 1, 10),
      rated("big-50-few", 5, 10, { runs: 9 }),
      rated("big-50-many", 10, 20),
      rated("tie-b", 8, 10),
      rated("tie-a", 8, 10),
      rated("tie-runs", 8, 10, { runs: 2 }),
    ]);
    expect(names()).toEqual([
      "tie-runs", "tie-a", "tie-b", "big-50-many", "big-50-few", "big-10", "small-100", "none-many", "none-a", "none-b", "Deleted agents",
    ]);
  });

  it("orders equal agents of one name by id (AC-16)", () => {
    show([row("z", { agent_name: "Twin" }), row("y", { agent_name: "Twin" })]);
    expect(screen.getAllByRole("link").map((l) => l.getAttribute("href")!.split("?")[0])).toEqual(["/agents/y", "/agents/z"]);
  });

  it("keeps the groups when the accept rate is reversed (AC-33, AC-34, AC-35)", () => {
    show([rated("big-90", 9, 10), rated("big-10", 1, 10), rated("small-100", 9, 9), rated("small-0", 0, 5), deleted(), row("none")]);
    sortBy("Accept rate");
    expect(names()).toEqual(["big-10", "big-90", "small-0", "small-100", "none", "Deleted agents"]);
    expect(header("Accept rate")).toHaveAttribute("aria-sort", "ascending");
    sortBy("Accept rate");
    expect(names()).toEqual(["big-90", "big-10", "small-100", "small-0", "none", "Deleted agents"]);
  });

  const low = rated("low", 9, 10, { runs: 1, avg_cost_usd: 0.1, avg_duration_ms: 1, last_run_at: "2026-12-01T00:00:00.000Z" });
  const high = rated("high", 9, 9, { runs: 9, avg_cost_usd: 0.9, avg_duration_ms: 9, last_run_at: "2026-12-09T00:00:00.000Z" });
  const unknown = row("unknown", { runs: 5, avg_cost_usd: null, avg_duration_ms: null, last_run_at: "2026-12-05T00:00:00.000Z" });

  it.each([
    ["Runs", ["high", "unknown", "low", "idle"], ["idle", "low", "unknown", "high"]],
    ["Avg cost", ["high", "low", "idle", "unknown"], ["low", "high", "idle", "unknown"]],
    ["Avg duration", ["high", "low", "idle", "unknown"], ["low", "high", "idle", "unknown"]],
    ["Last run", ["high", "unknown", "low", "idle"], ["low", "unknown", "high", "idle"]],
  ])("sorts by %s, highest first, then reversed, without groups (AC-17, AC-32 to AC-35)", (name, down, up) => {
    show([low, idle("idle"), deleted(), unknown, high]);
    sortBy(name);
    expect(names()).toEqual([...down, "Deleted agents"]);
    sortBy(name);
    expect(names()).toEqual([...up, "Deleted agents"]);
    sortBy(name);
    expect(names()).toEqual([...down, "Deleted agents"]);
  });

  it("keeps equal values in name order in both directions (AC-34)", () => {
    show([row("b"), row("a")]);
    sortBy("Runs");
    expect(names()).toEqual(["a", "b"]);
    sortBy("Runs");
    expect(names()).toEqual(["a", "b"]);
  });

  it("states the applied order in the headers, also after the keyboard (AC-32, AC-37)", () => {
    show([low, high]);
    const state = () => HEADERS.map((name) => header(name).getAttribute("aria-sort"));
    expect(state()).toEqual(["none", "none", "none", "descending", "none"]);
    HEADERS.filter((name) => name !== "Accept rate").forEach((name) => {
      const button = within(header(name)).getByRole("button");
      button.focus();
      expect(button).toHaveFocus();
      fireEvent.click(button, { detail: 0 });
      expect(header(name)).toHaveAttribute("aria-sort", "descending");
      expect(names()).toEqual(["high", "low"]);
      sortBy(name, { detail: 0 });
      expect(state()).toEqual(HEADERS.map((n) => (n === name ? "ascending" : "none")));
    });
    sortBy("Accept rate", { detail: 0 });
    expect(state()).toEqual(["none", "none", "none", "descending", "none"]);
    sortBy("Accept rate", { detail: 0 });
    expect(state()).toEqual(["none", "none", "none", "ascending", "none"]);
    for (const name of ["Agent", "View"]) expect(header(name)).not.toHaveAttribute("aria-sort");
  });
});
