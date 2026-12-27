import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider, focusManager, onlineManager } from "@tanstack/react-query";
import type { AgentPerf, AgentPerfRow } from "@devdigest/shared";
import { IntlProvider } from "@/test/intl";
import { AgentPerformanceView } from "./AgentPerformanceView";

const nav = vi.hoisted(() => ({ query: "", listeners: new Set<() => void>() }));
const go = (url: string) => {
  nav.query = url.split("?")[1] ?? "";
  nav.listeners.forEach((l) => l());
};

vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useRouter: () => ({ replace: go }),
    useSearchParams: () =>
      new URLSearchParams(
        useSyncExternalStore(
          (l) => {
            nav.listeners.add(l);
            return () => nav.listeners.delete(l);
          },
          () => nav.query,
        ),
      ),
  };
});
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));

const row = (id: string | null, patch: Partial<AgentPerfRow> = {}): AgentPerfRow => ({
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
const PERF: AgentPerf = {
  period_start: "2026-11-27T15:30:00.000Z",
  period_end: "2026-12-27T15:30:00.000Z",
  totals: {
    runs: 253, excluded_runs: 0, unknown_cost_runs: 0, total_cost_usd: 8.74, accepted: 11, decisions: 20, accept_rate: 0.55,
  },
  agents: [
    row("Security", { runs: 142, total_cost_usd: 6, accepted: 1, decisions: 10, accept_rate: 0.1 }),
    row("General", { runs: 111, total_cost_usd: 2.74, accepted: 10, decisions: 10, accept_rate: 1 }),
  ],
  cost_by_model: [
    { model: "small", total_cost_usd: 0.004 },
    { model: "large", total_cost_usd: 8.736 },
  ],
};
const totals = (patch: Partial<AgentPerf["totals"]>) => ({ totals: { ...PERF.totals, ...patch } });
const NOTHING = totals({ runs: 0, total_cost_usd: null, accepted: 0, decisions: 0, accept_rate: null });

const ok = (body: AgentPerf) => new Response(JSON.stringify(body), { status: 200 });
const fail = () => new Response(JSON.stringify({ error: { code: "x", message: "boom" } }), { status: 500 });
const fetchMock = vi.fn<(url: string) => Promise<Response>>();
const requests = () => fetchMock.mock.calls.map(([url]) => new URL(url)).filter((u) => u.pathname === "/agents/performance");
const answer = (patch: Partial<AgentPerf> = {}) => fetchMock.mockImplementation(async () => ok({ ...PERF, ...patch }));
const hold = () => {
  let resolve!: (r: Response) => void;
  fetchMock.mockImplementationOnce(() => new Promise((r) => (resolve = r)));
  return (body: AgentPerf) => act(async () => resolve(ok(body)));
};

let qc: QueryClient;
const mount = (query = "") => {
  nav.query = query;
  return render(
    <QueryClientProvider client={qc}>
      <IntlProvider>
        <AgentPerformanceView />
      </IntlProvider>
    </QueryClientProvider>,
  );
};
const loading = () => screen.queryByRole("status", { name: "Loading statistics" });
const open = async (query = "") => {
  const view = mount(query);
  await waitFor(() => expect(loading()).toBeNull());
  return view;
};
const button = (name: string) => screen.getByRole("button", { name });
const card = (label: string) => within(screen.getByText(label).parentElement!.parentElement!);
const breakdown = (name: string) => within(screen.getByRole("region", { name }));
const legend = (name: string) => breakdown(name).getAllByRole("listitem").map((li) => li.textContent);
const names = () => screen.getAllByRole("row").slice(1).map((r) => within(r).getAllByRole("cell")[0]!.textContent);

beforeAll(() => {
  vi.stubEnv("TZ", "America/New_York");
});
afterAll(() => {
  vi.unstubAllEnvs();
});
beforeEach(() => {
  qc = new QueryClient({ defaultOptions: { queries: { retry: 1, retryDelay: 1, staleTime: 30_000, refetchOnWindowFocus: false } } });
  vi.stubGlobal("fetch", fetchMock);
  answer();
});
afterEach(() => {
  cleanup();
  fetchMock.mockReset();
  vi.unstubAllGlobals();
});

describe("Agent Performance cards", () => {
  it("shows the four totals (AC-6, AC-7, AC-8, AC-13)", async () => {
    await open();
    expect(card("Total runs").getByText("253")).toBeInTheDocument();
    expect(card("Total cost").getByText("$8.740")).toBeInTheDocument();
    expect(card("Total cost").getByText("DevDigest estimate, not reconciled billing data")).toBeInTheDocument();
    expect(card("Avg accept rate").getByText("55%")).toBeInTheDocument();
    expect(card("Avg accept rate").getByText("11 of 20 decisions")).toBeInTheDocument();
    const active = card("Most-active agent");
    for (const text of ["Security", "142 runs · 10%", "1 of 10 decisions"]) expect(active.getByText(text)).toBeInTheDocument();
    expect(screen.queryByText("Small sample")).toBeNull();
  });

  it.each([
    [0, "no decisions yet", 0],
    [1, "100%", 1],
    [9, "100%", 1],
    [10, "100%", 0],
  ])("shows both rates by the rules of SPEC-05 with %i decisions (AC-7)", async (n, text, marks) => {
    const rate = { accepted: n, decisions: n, accept_rate: n ? 1 : null };
    answer({ ...totals(rate), agents: [row("only", { runs: 2, ...rate })] });
    await open();
    expect(card("Avg accept rate").getByText(text)).toBeInTheDocument();
    expect(card("Most-active agent").getByText(`2 runs · ${text}`)).toBeInTheDocument();
    for (const label of ["Avg accept rate", "Most-active agent"]) {
      expect(card(label).queryAllByText("Small sample")).toHaveLength(marks);
    }
  });

  it.each<[string, AgentPerfRow[], string]>([
    ["more runs", [row("a", { runs: 2 }), row("b", { runs: 3 }), row(null, { runs: 99 })], "b"],
    ["a later last run", [row("a"), row("b", { last_run_at: "2026-12-21T00:00:00.000Z" })], "b"],
    ["the lowest id", [row("b"), row("a")], "a"],
  ])("chooses the most active existing agent by %s (AC-8)", async (_name, agents, expected) => {
    answer({ agents });
    await open();
    expect(card("Most-active agent").getByText(expected)).toBeInTheDocument();
  });

  it("says when only deleted agents ran (AC-9)", async () => {
    answer({ agents: [row("idle", { runs: 0, total_cost_usd: null, last_run_at: null }), row(null, { runs: 5 })] });
    await open();
    expect(card("Most-active agent").getByText("No existing agent ran in this period")).toBeInTheDocument();
  });

  it("says unknown, never $0, and counts the runs without a cost (AC-10, AC-12, AC-38)", async () => {
    const none = { runs: 2, unknown_cost_runs: 2, total_cost_usd: null, avg_cost_usd: null };
    answer({ ...totals(none), agents: [row("a", none)], cost_by_model: [{ model: null, total_cost_usd: null }] });
    const { container } = await open();
    expect(card("Total cost").getByText("unknown")).toBeInTheDocument();
    expect(card("Total cost").getByText("2 runs with an unknown cost not included")).toBeInTheDocument();
    expect(legend("By agent")).toEqual(["aunknown"]);
    expect(legend("By model")).toEqual(["unknown modelunknown"]);
    expect(container.querySelectorAll(".recharts-pie-sector")).toHaveLength(2);
    expect(screen.queryByText(/\$0/)).toBeNull();
  });

  it.each([
    [0, "0 failed or cancelled runs not included"],
    [1, "1 failed or cancelled run not included"],
    [3, "3 failed or cancelled runs not included"],
  ])("shows the number of excluded runs: %i (AC-11)", async (excluded_runs, text) => {
    answer(totals({ excluded_runs }));
    await open();
    expect(screen.getByText(text)).toBeInTheDocument();
  });
});

describe("Agent Performance breakdown", () => {
  it("names every entry with counted runs, highest cost first (AC-13, AC-19)", async () => {
    answer({
      agents: [
        row("cheap", { total_cost_usd: 0.004 }),
        row("dark", { total_cost_usd: null }),
        row("dear", { total_cost_usd: 6 }),
        row("idle", { runs: 0, total_cost_usd: null }),
        row(null, { total_cost_usd: 2 }),
      ],
      cost_by_model: [...PERF.cost_by_model, { model: null, total_cost_usd: 1 }],
    });
    const { container } = await open();
    expect(legend("By agent")).toEqual(["dear$6.000", "Deleted agents$2.000", "cheap$0.0040", "darkunknown"]);
    expect(legend("By model")).toEqual(["large$8.736", "unknown model$1.000", "small$0.0040"]);
    expect(container.querySelectorAll(".recharts-pie-sector")).toHaveLength(6);
    for (const name of ["By agent", "By model"]) {
      expect(breakdown(name).getByText("DevDigest estimate, not reconciled billing data")).toBeInTheDocument();
    }
  });

  it("gives entries after the eighth one neutral colour", async () => {
    answer({ cost_by_model: Array.from({ length: 10 }, (_, i) => ({ model: `m${i}`, total_cost_usd: 10 - i })) });
    await open();
    const colors = [...screen.getByRole("region", { name: "By model" }).querySelectorAll("path.recharts-sector")].map((p) => p.getAttribute("fill"));
    expect(new Set(colors.slice(0, 8)).size).toBe(8);
    expect(colors.slice(8)).toEqual(["var(--series-other)", "var(--series-other)"]);
  });
});

describe("Agent Performance period", () => {
  it("applies 30 days, then the chosen period, with one request each (AC-20, AC-24, NFR-4)", async () => {
    await open();
    expect(button("30 days")).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(/^Nov 27, 2026, 10:30\sAM\sEST\s–\sDec 27, 2026, 10:30\sAM\sEST$/)).toBeInTheDocument();
    fireEvent.click(button("1 day"));
    await screen.findByText("253");
    expect(nav.query).toBe("period=1d");
    expect(button("1 day")).toHaveAttribute("aria-pressed", "true");
    expect(button("30 days")).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(button("30 days"));
    await screen.findByText("253");
    expect(nav.query).toBe("period=30d");
    expect(button("30 days")).toHaveAttribute("aria-pressed", "true");
    expect(requests().map((u) => u.search)).toEqual(["?period=30d", "?period=1d", "?period=30d"]);
  });

  it.each([
    ["", "period=30d"],
    ["period=1d", "period=1d"],
    ["from=2026-12-01&to=2026-12-05", "from=2026-12-01&to=2026-12-05"],
  ])("gives View the shown period: %s (AC-18)", async (query, expected) => {
    await open(query);
    expect(screen.getByRole("link", { name: "View General" })).toHaveAttribute("href", `/agents/General?tab=stats&${expected}`);
  });

  it("accepts a range with future days (EC-12)", async () => {
    await open("from=2099-01-01&to=2099-01-02");
    expect(button("Custom range")).toHaveAttribute("aria-pressed", "true");
    expect(requests()[0]!.searchParams.get("to")).toBe("2099-01-03T05:00:00.000Z");
  });

  it("shows only the answer for the last choice (EC-12)", async () => {
    await open();
    const day = hold();
    const month = hold();
    fireEvent.click(button("1 day"));
    fireEvent.click(button("30 days"));
    await month({ ...PERF, ...totals({ runs: 30 }) });
    expect(await screen.findByText("30")).toBeInTheDocument();
    await day({ ...PERF, ...totals({ runs: 1000 }) });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByText("30")).toBeInTheDocument();
    expect(screen.queryByText("1000")).toBeNull();
  });

  it("keeps the numbers when the browser reconnects or regains focus (EC-12)", async () => {
    await open();
    await act(async () => {
      onlineManager.setOnline(false);
      onlineManager.setOnline(true);
      focusManager.setFocused(false);
      focusManager.setFocused(true);
      await new Promise((r) => setTimeout(r, 20));
    });
    focusManager.setFocused(undefined);
    expect(requests()).toHaveLength(1);
    expect(screen.getByText("253")).toBeInTheDocument();
  });

  it("asks for whole local days of a custom range and shows them (AC-20, AC-21, AC-24)", async () => {
    await open();
    fireEvent.click(button("Custom range"));
    fireEvent.change(screen.getByLabelText("First day"), { target: { value: "2026-03-07" } });
    fireEvent.change(screen.getByLabelText("Last day"), { target: { value: "2026-03-08" } });
    fireEvent.click(button("Apply"));
    await screen.findByText("253");
    expect(nav.query).toBe("from=2026-03-07&to=2026-03-08");
    expect(Object.fromEntries(requests()[1]!.searchParams)).toEqual({
      from: "2026-03-07T05:00:00.000Z",
      to: "2026-03-09T04:00:00.000Z",
    });
    expect(screen.getByText(/^March 7\s–\s8, 2026$/)).toBeInTheDocument();
  });

  it("applies each kind of period from the address (AC-20)", async () => {
    for (const [query, name] of [["period=1d", "1 day"], ["period=30d", "30 days"], ["from=2026-12-01&to=2026-12-05", "Custom range"]] as const) {
      const { unmount } = await open(query);
      expect(button(name)).toHaveAttribute("aria-pressed", "true");
      expect(screen.queryByText(/not valid/)).toBeNull();
      unmount();
    }
  });

  it.each([
    ["", "2026-12-05", "Enter a valid first and last day."],
    ["2026-12-05", "2026-12-01", "The first day must not be after the last day."],
  ])("keeps the period when a range is wrong: %s to %s (AC-22)", async (from, to, reason) => {
    await open();
    fireEvent.click(button("Custom range"));
    fireEvent.change(screen.getByLabelText("First day"), { target: { value: from } });
    fireEvent.change(screen.getByLabelText("Last day"), { target: { value: to } });
    fireEvent.click(button("Apply"));
    expect(screen.getByRole("alert")).toHaveTextContent(reason);
    expect(button("30 days")).toHaveAttribute("aria-pressed", "true");
    expect(requests()).toHaveLength(1);
  });

  it.each(["period=7d", "from=2026-12-05&to=2026-12-01"])("says that the address was not valid: %s (AC-23)", async (query) => {
    await open(query);
    expect(screen.getByText("The period in the address is not valid, so 30 days is used.")).toBeInTheDocument();
    expect(requests().map((u) => u.search)).toEqual(["?period=30d"]);
  });
});

describe("Agent Performance states", () => {
  it("shows no numbers while loading, on opening and on a period change (AC-25)", async () => {
    const first = hold();
    mount();
    expect(loading()).toBeInTheDocument();
    expect(screen.queryByText("Total runs")).toBeNull();
    await first(PERF);
    expect(await screen.findByText("253")).toBeInTheDocument();
    hold();
    fireEvent.click(button("1 day"));
    expect(loading()).toBeInTheDocument();
    expect(screen.queryByText("253")).toBeNull();
  });

  it.each<[string, Partial<AgentPerf>]>([
    ["no agents", { ...NOTHING, agents: [], cost_by_model: [] }],
    ["agents without runs", { ...NOTHING, agents: [row("idle", { runs: 0 })], cost_by_model: [] }],
    ["only excluded runs", { totals: { ...NOTHING.totals, excluded_runs: 2 }, agents: [row("idle", { runs: 0 })], cost_by_model: [] }],
  ])("shows one empty state instead of values: %s (AC-11, AC-24, AC-26)", async (_name, patch) => {
    answer(patch);
    await open("from=2026-12-01&to=2026-12-05");
    expect(screen.getByText("No completed runs in this period")).toBeInTheDocument();
    expect(screen.getByText(/failed or cancelled runs not included/)).toBeInTheDocument();
    expect(screen.getByText(/^December 1\s–\s5, 2026$/)).toBeInTheDocument();
    expect(screen.queryByText("Total runs")).toBeNull();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.queryByRole("region")).toBeNull();
  });

  it("shows an error with Retry instead of any number (AC-27)", async () => {
    fetchMock.mockImplementation(async () => fail());
    await open();
    expect(screen.getByRole("alert")).toHaveTextContent("Could not load statistics");
    answer();
    fireEvent.click(button("Retry"));
    expect(await screen.findByText("253")).toBeInTheDocument();
    fetchMock.mockImplementation(async () => fail());
    fireEvent.click(button("1 day"));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.queryByText("253")).toBeNull();
  });

  it("loads current data each time the page is opened (AC-28)", async () => {
    const { unmount } = await open();
    unmount();
    const again = hold();
    mount();
    expect(loading()).toBeInTheDocument();
    expect(screen.queryByText("253")).toBeNull();
    await again({ ...PERF, ...totals({ runs: 254 }) });
    expect(await screen.findByText("254")).toBeInTheDocument();
    expect(requests()).toHaveLength(2);
  });

  it("asks again when the page is left and reopened while loading (AC-28)", async () => {
    const stale = hold();
    mount().unmount();
    answer(totals({ runs: 254 }));
    mount();
    expect(await screen.findByText("254")).toBeInTheDocument();
    await stale(PERF);
    expect(screen.getByText("254")).toBeInTheDocument();
    expect(requests()).toHaveLength(2);
  });

  it("sorts without a request or a new address, and keeps the order for another period (AC-36, EC-13)", async () => {
    await open("period=30d");
    expect(names()).toEqual(["General", "Security"]);
    const before = fetchMock.mock.calls.length;
    fireEvent.click(button("Runs"));
    expect(names()).toEqual(["Security", "General"]);
    expect(fetchMock).toHaveBeenCalledTimes(before);
    expect(nav.query).toBe("period=30d");
    fireEvent.click(button("1 day"));
    await screen.findByText("253");
    expect(names()).toEqual(["Security", "General"]);
  });
});
