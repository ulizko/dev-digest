import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider, focusManager, onlineManager } from "@tanstack/react-query";
import type { AgentStats } from "@devdigest/shared";
import { IntlProvider } from "@/test/intl";
import { StatsTab } from "./StatsTab";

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

const STATS: AgentStats = {
  agent_id: "a1",
  period_start: "2026-11-27T15:30:00.000Z",
  period_end: "2026-12-27T15:30:00.000Z",
  runs: 14,
  excluded_runs: 0,
  unknown_cost_runs: 0,
  total_cost_usd: 0.42,
  avg_cost_usd: 0.03,
  avg_duration_ms: 12_340,
  accepted: 9,
  decisions: 12,
  accept_rate: 0.75,
  last_run_at: "2026-12-20T15:05:00.000Z",
};
const EMPTY: AgentStats = {
  ...STATS,
  runs: 0,
  total_cost_usd: null,
  avg_cost_usd: null,
  avg_duration_ms: null,
  accepted: 0,
  decisions: 0,
  accept_rate: null,
  last_run_at: null,
};

const ok = (body: AgentStats) => new Response(JSON.stringify(body), { status: 200 });
const fail = () => new Response(JSON.stringify({ error: { code: "x", message: "boom" } }), { status: 500 });
const fetchMock = vi.fn<(url: string) => Promise<Response>>();
const requests = () => fetchMock.mock.calls.map(([url]) => new URL(url));
const answer = (patch: Partial<AgentStats> = {}) => fetchMock.mockImplementation(async () => ok({ ...STATS, ...patch }));

let qc: QueryClient;
const tree = (agentId = "a1") => (
  <QueryClientProvider client={qc}>
    <IntlProvider>
      <StatsTab agentId={agentId} />
    </IntlProvider>
  </QueryClientProvider>
);
const open = async (query = "tab=stats") => {
  nav.query = query;
  const view = render(tree());
  await waitFor(() => expect(screen.queryByRole("status", { name: "Loading statistics" })).toBeNull());
  return view;
};
const button = (name: string) => screen.getByRole("button", { name });
const setRange = (from: string, to: string) => {
  fireEvent.change(screen.getByLabelText("First day"), { target: { value: from } });
  fireEvent.change(screen.getByLabelText("Last day"), { target: { value: to } });
  fireEvent.click(button("Apply"));
};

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

describe("StatsTab values", () => {
  it("shows runs, cost, duration, accept rate and last run (AC-2, AC-7, AC-8)", async () => {
    await open();
    for (const text of ["14", "$0.420", "$0.030", "12.3 sec", "75%", "9 of 12 decisions"]) {
      expect(screen.getByText(text)).toBeInTheDocument();
    }
    expect(screen.getByText(/^Dec 20, 2026, 10:05\sAM$/)).toBeInTheDocument();
    expect(screen.getAllByText("DevDigest estimate, not reconciled billing data")).toHaveLength(2);
    expect(screen.queryByText(/unknown/)).toBeNull();
  });

  it.each([
    [0, "0 failed or cancelled runs not included"],
    [1, "1 failed or cancelled run not included"],
    [3, "3 failed or cancelled runs not included"],
  ])("always shows how many runs are excluded: %i (AC-3)", async (excluded_runs, text) => {
    answer({ excluded_runs });
    await open();
    expect(screen.getByText(text)).toBeInTheDocument();
  });

  it("counts the runs with an unknown cost (AC-5)", async () => {
    answer({ unknown_cost_runs: 1 });
    await open();
    expect(screen.getByText("1 run with an unknown cost not included")).toBeInTheDocument();
  });

  it("shows unknown values as unknown, and a zero cost as $0 (AC-6)", async () => {
    answer({ unknown_cost_runs: 14, total_cost_usd: null, avg_cost_usd: null, avg_duration_ms: null });
    const { unmount } = await open();
    expect(screen.getAllByText("unknown")).toHaveLength(3);
    unmount();
    answer({ total_cost_usd: 0, avg_cost_usd: 0 });
    await open();
    expect(screen.getAllByText("$0")).toHaveLength(2);
  });

  it("shows no rate without decisions (AC-9)", async () => {
    answer({ accepted: 0, decisions: 0, accept_rate: null });
    await open();
    expect(screen.getByText("no decisions yet")).toBeInTheDocument();
    expect(screen.queryByText(/0%/)).toBeNull();
    expect(screen.queryByText("Small sample")).toBeNull();
  });

  it.each([
    [1, true],
    [9, true],
    [10, false],
  ])("marks a small sample: %i decisions (AC-10)", async (decisions, marked) => {
    answer({ accepted: 1, decisions, accept_rate: 1 / decisions });
    await open();
    expect(screen.queryAllByText("Small sample")).toHaveLength(marked ? 1 : 0);
  });
});

describe("StatsTab period", () => {
  it("applies 30 days without a period in the address (AC-11, AC-12)", async () => {
    await open();
    const period = within(screen.getByRole("group", { name: "Period" }));
    expect(period.getAllByRole("button").map((b) => [b.textContent, b.getAttribute("aria-pressed")])).toEqual([
      ["1 day", "false"],
      ["30 days", "true"],
      ["Custom range", "false"],
    ]);
    expect(requests().map((u) => u.pathname + u.search)).toEqual(["/agents/a1/stats?period=30d"]);
    expect(screen.queryByText(/not valid/)).toBeNull();
  });

  it("puts a named period in the address and asks once for it (AC-13, NFR-4)", async () => {
    await open();
    fireEvent.click(button("1 day"));
    await screen.findByText("14");
    expect(nav.query).toBe("tab=stats&period=1d");
    expect(button("1 day")).toHaveAttribute("aria-pressed", "true");
    expect(requests().map((u) => u.search)).toEqual(["?period=30d", "?period=1d"]);
    fireEvent.click(button("30 days"));
    await screen.findByText("14");
    expect(nav.query).toBe("tab=stats&period=30d");
  });

  it("applies a custom range as whole local days over a clock change (AC-13, AC-16)", async () => {
    await open();
    fireEvent.click(button("Custom range"));
    expect(requests()).toHaveLength(1);
    setRange("2026-03-08", "2026-03-08");
    await screen.findByText("14");
    expect(nav.query).toBe("tab=stats&from=2026-03-08&to=2026-03-08");
    expect(Object.fromEntries(requests()[1]!.searchParams)).toEqual({
      from: "2026-03-08T05:00:00.000Z",
      to: "2026-03-09T04:00:00.000Z",
    });
    expect(button("Custom range")).toHaveAttribute("aria-pressed", "true");
  });

  it("applies the period of the address (AC-14)", async () => {
    for (const [query, name] of [["period=1d", "1 day"], ["period=30d", "30 days"]] as const) {
      const { unmount } = await open(`tab=stats&${query}`);
      expect(button(name)).toHaveAttribute("aria-pressed", "true");
      expect(screen.queryByText(/not valid/)).toBeNull();
      unmount();
    }
    await open("tab=stats&from=2026-12-01&to=2026-12-05");
    expect(screen.queryByText(/not valid/)).toBeNull();
    expect(screen.getByLabelText("First day")).toHaveValue("2026-12-01");
    expect(screen.getByLabelText("Last day")).toHaveValue("2026-12-05");
    expect(requests().map((u) => u.search)).toEqual([
      "?period=1d",
      "?period=30d",
      "?from=2026-12-01T05%3A00%3A00.000Z&to=2026-12-06T05%3A00%3A00.000Z",
    ]);
  });

  it.each([
    ["", "2026-12-05", "Enter a valid first and last day."],
    ["2026-12-05", "2026-12-01", "The first day must not be after the last day."],
  ])("keeps the period when a range is wrong: %s to %s (AC-17)", async (from, to, reason) => {
    await open();
    fireEvent.click(button("Custom range"));
    setRange(from, to);
    expect(screen.getByRole("alert")).toHaveTextContent(reason);
    for (const label of ["First day", "Last day"]) {
      expect(screen.getByLabelText(label)).toHaveAccessibleDescription(reason);
      expect(screen.getByLabelText(label)).toBeInvalid();
    }
    expect(nav.query).toBe("tab=stats");
    expect(button("30 days")).toHaveAttribute("aria-pressed", "true");
    expect(requests()).toHaveLength(1);
  });

  it.each(["period=7d", "from=x&to=2026-12-05", "from=2026-12-01", "from=2026-12-05&to=2026-12-01"])(
    "says that the address was not valid and uses 30 days: %s (AC-18)",
    async (query) => {
      await open(`tab=stats&${query}`);
      expect(screen.getByText("The period in the address is not valid, so 30 days is used.")).toBeInTheDocument();
      expect(requests().map((u) => u.search)).toEqual(["?period=30d"]);
    },
  );

  it("shows exact times for a named period and the chosen days for a range (AC-19)", async () => {
    const { unmount } = await open();
    expect(screen.getByText(/^Nov 27, 2026, 10:30\sAM\sEST\s–\sDec 27, 2026, 10:30\sAM\sEST$/)).toBeInTheDocument();
    unmount();
    answer({ period_start: "2026-12-26T15:30:00.000Z" });
    const day = await open("tab=stats&period=1d");
    expect(screen.getByText(/^Dec 26, 2026, 10:30\sAM\sEST\s–\sDec 27, 2026, 10:30\sAM\sEST$/)).toBeInTheDocument();
    day.unmount();
    const several = await open("tab=stats&from=2026-12-01&to=2026-12-05");
    expect(screen.getByText(/^December 1\s–\s5, 2026$/)).toBeInTheDocument();
    several.unmount();
    await open("tab=stats&from=2026-12-05&to=2026-12-05");
    expect(screen.getByText("December 5, 2026")).toBeInTheDocument();
  });
});

describe("StatsTab states", () => {
  const pending = () => {
    let resolve!: (r: Response) => void;
    fetchMock.mockImplementationOnce(() => new Promise((r) => (resolve = r)));
    return (body: AgentStats) => act(async () => resolve(ok(body)));
  };
  const loading = () => screen.queryByRole("status", { name: "Loading statistics" });

  it("shows no numbers while loading, on opening and on a period change (AC-20)", async () => {
    const first = pending();
    nav.query = "tab=stats";
    render(tree());
    expect(loading()).toBeInTheDocument();
    expect(screen.queryByText("Total runs")).toBeNull();
    await first(STATS);
    expect(await screen.findByText("14")).toBeInTheDocument();

    const second = pending();
    fireEvent.click(button("1 day"));
    expect(loading()).toBeInTheDocument();
    expect(screen.queryByText("14")).toBeNull();
    await second({ ...STATS, runs: 2 });
    expect(await screen.findByText("2")).toBeInTheDocument();
  });

  it("shows only the answer for the last choice (EC-14)", async () => {
    await open();
    const day = pending();
    const month = pending();
    fireEvent.click(button("1 day"));
    fireEvent.click(button("30 days"));
    await month({ ...STATS, runs: 30 });
    expect(await screen.findByText("30")).toBeInTheDocument();
    await day({ ...STATS, runs: 1 });
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.getByText("30")).toBeInTheDocument();
    expect(screen.queryByText("1")).toBeNull();
  });

  it("shows an empty state instead of values, with the excluded runs and the period (AC-3, AC-19, AC-21)", async () => {
    answer({ ...EMPTY, excluded_runs: 2 });
    await open("tab=stats&from=2026-12-01&to=2026-12-05");
    expect(screen.getByText("No completed runs in this period")).toBeInTheDocument();
    expect(screen.getByText("2 failed or cancelled runs not included")).toBeInTheDocument();
    expect(screen.getByText(/^December 1\s–\s5, 2026$/)).toBeInTheDocument();
    for (const text of ["Total runs", "Total cost", "Accept rate", "Last run", "unknown", "no decisions yet"]) {
      expect(screen.queryByText(text)).toBeNull();
    }
  });

  it("shows an error with Retry when loading fails (AC-22)", async () => {
    fetchMock.mockImplementation(async () => fail());
    await open();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("alert")).toHaveTextContent("Could not load statistics");
    expect(screen.queryByText("Total runs")).toBeNull();
    answer();
    fireEvent.click(button("Retry"));
    expect(await screen.findByText("14")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("shows an error instead of earlier numbers when a period change or a reopening fails (AC-22)", async () => {
    const { unmount } = await open();
    fetchMock.mockImplementation(async () => fail());
    fireEvent.click(button("1 day"));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    expect(screen.queryByText("14")).toBeNull();
    unmount();
    await open("tab=stats");
    expect(screen.getByRole("alert")).toBeInTheDocument();
    expect(screen.queryByText("14")).toBeNull();
  });

  it("keeps the numbers of an open tab when the browser reconnects or regains focus (EC-13)", async () => {
    await open();
    await act(async () => {
      onlineManager.setOnline(false);
      onlineManager.setOnline(true);
      focusManager.setFocused(false);
      focusManager.setFocused(true);
      await new Promise((r) => setTimeout(r, 20));
    });
    focusManager.setFocused(undefined);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.getByText("14")).toBeInTheDocument();
  });

  it("loads current data each time the tab is opened (AC-23)", async () => {
    const { unmount } = await open();
    unmount();
    const again = pending();
    render(tree());
    expect(loading()).toBeInTheDocument();
    expect(screen.queryByText("14")).toBeNull();
    await again({ ...STATS, runs: 15 });
    expect(await screen.findByText("15")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
