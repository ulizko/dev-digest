import { afterEach, beforeEach, expect, it, vi } from "vitest";
import React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { IntlProvider } from "@/test/intl";
import AgentEditorPage from "./page";

const nav = vi.hoisted(() => ({ url: "", listeners: new Set<() => void>() }));
const go = (url: string) => {
  nav.url = url;
  nav.listeners.forEach((l) => l());
};

vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  const useUrl = () =>
    useSyncExternalStore(
      (l) => {
        nav.listeners.add(l);
        return () => nav.listeners.delete(l);
      },
      () => nav.url,
    );
  return {
    useParams: () => ({ id: useUrl().split("?")[0]!.split("/").pop() }),
    useRouter: () => ({ replace: go, push: go }),
    useSearchParams: () => new URLSearchParams(useUrl().split("?")[1]),
  };
});
vi.mock("../../../components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock("../../../lib/confirm", () => ({ useConfirm: () => async () => false }));

const agent = (id: string, name: string) => ({
  id,
  name,
  description: "",
  provider: "openai",
  model: "m",
  system_prompt: "p",
  output_schema: null,
  strategy: "single-pass",
  ci_fail_on: "critical",
  repo_intel: true,
  enabled: true,
  version: 1,
  skill_count: 0,
});
const agents = [agent("a1", "First agent"), agent("a2", "Second agent")];
const stats = {
  agent_id: "a1",
  period_start: "2026-12-01T00:00:00.000Z",
  period_end: "2026-12-06T00:00:00.000Z",
  runs: 777,
  excluded_runs: 0,
  unknown_cost_runs: 0,
  total_cost_usd: 1,
  avg_cost_usd: 1,
  avg_duration_ms: 1000,
  accepted: 0,
  decisions: 0,
  accept_rate: null,
  last_run_at: "2026-12-02T00:00:00.000Z",
};
const fetchMock = vi.fn(async (url: string) => {
  const { pathname } = new URL(url);
  if (pathname === "/agents/a2/stats") return new Promise<Response>(() => {});
  if (pathname.startsWith("/agents/gone")) {
    return new Response(JSON.stringify({ error: { code: "not_found", message: "Agent not found" } }), { status: 404 });
  }
  const body = pathname === "/agents" ? agents : pathname.endsWith("/stats") ? stats : agents.find((a) => pathname === `/agents/${a.id}`);
  return new Response(JSON.stringify(body), { status: 200 });
});

beforeEach(() => vi.stubGlobal("fetch", fetchMock));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

it("keeps the Stats period and hides the old numbers when another agent is opened (SPEC-05 AC-15, AC-20)", async () => {
  nav.url = "/agents/a1?tab=stats&from=2026-12-01&to=2026-12-05";
  render(
    <QueryClientProvider client={new QueryClient()}>
      <IntlProvider>
        <AgentEditorPage />
      </IntlProvider>
    </QueryClientProvider>,
  );
  await screen.findByText("777");
  fireEvent.click(screen.getByText("Second agent"));

  expect(await screen.findByRole("status", { name: "Loading statistics" })).toBeInTheDocument();
  expect(screen.queryByText("777")).toBeNull();
  expect(nav.url).toBe("/agents/a2?tab=stats&from=2026-12-01&to=2026-12-05");
  const asked = fetchMock.mock.calls.map(([url]) => new URL(url)).filter((u) => u.pathname.endsWith("/stats"));
  expect(asked.map((u) => u.pathname)).toEqual(["/agents/a1/stats", "/agents/a2/stats"]);
  expect(asked[1]!.search).toBe(asked[0]!.search);
});

it("shows the error state for an agent deleted before View was used (SPEC-06 EC-10)", async () => {
  nav.url = "/agents/gone?tab=stats&period=30d";
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <IntlProvider>
        <AgentEditorPage />
      </IntlProvider>
    </QueryClientProvider>,
  );
  expect(await screen.findByText("Couldn’t load this agent")).toBeInTheDocument();
  expect(screen.queryByText("Total runs")).toBeNull();
});
