import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { BlastRadiusResponse } from "@devdigest/shared";
import messages from "../../../../../../../../../../messages/en/blast.json";
import { BlastRadius } from "./BlastRadius";

const sym = (name: string) => ({ name, file: "src/x.ts", kind: "function" });

const BLAST: BlastRadiusResponse = {
  changed_symbols: [sym("getContext"), sym("other")],
  downstream: [
    {
      symbol: "getContext",
      file: "src/ctx.ts",
      callers: [
        { name: "listPulls", file: "src/a.ts", line: 12, endpoints: ["GET /pulls"] },
        { name: "listRuns", file: "src/b.ts", line: 40 },
      ],
      endpoints_affected: ["GET /pulls", "GET /runs"],
      crons_affected: ["nightly-sync"],
    },
    {
      symbol: "other",
      file: "src/o.ts",
      callers: [{ name: "run", file: "src/c.ts", line: 3 }],
      endpoints_affected: ["GET /pulls"],
      crons_affected: [],
    },
  ],
  summary: "s",
  sha: "abc123",
  degraded: false,
  reason: null,
};

let body: BlastRadiusResponse;
let indexUpdatedAt = "2026-12-17T00:00:00Z";
const fetchMock = vi.fn((url: string, init?: RequestInit) => {
  const path = new URL(url).pathname;
  const method = init?.method ?? "GET";
  if (method === "GET" && path === "/pulls/p1/blast") return json(body);
  if (method === "POST" && path === "/repos/r1/resync") return json({ status: "accepted" }, 202);
  if (method === "GET" && path === "/pulls/p1/history") return json({ history: [] });
  if (method === "GET" && path === "/repos/r1/index-state") return json({ status: "full", updatedAt: indexUpdatedAt });
  throw new Error(`unexpected ${method} ${path}`);
});
const json = (b: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } }));

function renderBlast(repoFullName: string | null = "acme/api") {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ blast: messages }}>
        <BlastRadius prId="p1" repoId="r1" repoFullName={repoFullName} headSha="h1" />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  body = BLAST;
  indexUpdatedAt = "2026-12-17T00:00:00Z";
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("BlastRadius", () => {
  it("shows stats counted from the response", async () => {
    renderBlast();
    expect(await screen.findByText("2 symbols")).toBeTruthy();
    expect(screen.getByText("3 callers")).toBeTruthy();
    expect(screen.getByText("2 endpoints")).toBeTruthy();
    expect(screen.getByText("1 cron/job")).toBeTruthy();
  });

  it("links a caller to the line at the head sha", async () => {
    renderBlast();
    const link = await screen.findByRole("link", { name: "src/a.ts:12" });
    expect(link.getAttribute("href")).toBe("https://github.com/acme/api/blob/abc123/src/a.ts#L12");
  });

  it("renders callers as plain text when sha is null", async () => {
    body = { ...BLAST, sha: null };
    renderBlast();
    expect(await screen.findByText("src/a.ts:12")).toBeTruthy();
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("renders endpoint and cron chips separately", async () => {
    renderBlast();
    expect(await screen.findByText("GET /runs")).toBeTruthy();
    expect(screen.getByText("nightly-sync")).toBeTruthy();
  });

  it("says so when nothing is downstream", async () => {
    body = { ...BLAST, downstream: [], changed_symbols: [sym("a"), sym("b"), sym("c")] };
    renderBlast();
    expect(await screen.findByText("3 changed symbols, no downstream callers found.")).toBeTruthy();
  });

  it("shows the reason and re-indexes on click", async () => {
    body = { ...BLAST, degraded: true, reason: "index_partial" };
    renderBlast();
    expect(await screen.findByText(/index is incomplete/)).toBeTruthy();
    await waitFor(() => expect(screen.getByRole("button", { name: "Re-index" }).hasAttribute("disabled")).toBe(false));
    fireEvent.click(screen.getByRole("button", { name: "Re-index" }));
    await waitFor(() =>
      expect(fetchMock.mock.calls.some(([u, i]) => i?.method === "POST" && u.endsWith("/repos/r1/resync"))).toBe(true),
    );
  });

  it("reloads the map once the re-index has written a new index", async () => {
    body = { ...BLAST, degraded: true, reason: "no_data" };
    renderBlast();
    await screen.findByText(/isn't indexed yet/);
    await waitFor(() => expect(screen.getByRole("button", { name: "Re-index" }).hasAttribute("disabled")).toBe(false));

    body = BLAST;
    indexUpdatedAt = "2026-12-17T00:05:00Z";
    fireEvent.click(screen.getByRole("button", { name: "Re-index" }));

    await waitFor(() => expect(screen.queryByText(/isn't indexed yet/)).toBeNull());
    expect(screen.getByText("2 symbols")).toBeTruthy();
  });

  it("offers no re-index when the flag is off", async () => {
    body = { ...BLAST, degraded: true, reason: "flag_off" };
    renderBlast();
    expect(await screen.findByText(/REPO_INTEL_ENABLED/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Re-index" })).toBeNull();
  });

  it("switches to the graph and back", async () => {
    renderBlast();
    await screen.findByText("2 symbols");
    const graph = screen.getByRole("button", { name: "Graph" });
    expect(graph.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(graph);
    expect(graph.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getAllByRole("group", { name: "Blast radius graph" })).toHaveLength(2);
    expect(screen.getAllByText("getContext()").length).toBeGreaterThan(0);
    expect(screen.queryByRole("link", { name: "src/a.ts:12" })).toBeNull();
    const caller = screen.getByRole("link", { name: /listPulls/ });
    expect(caller.getAttribute("href")).toBe("https://github.com/acme/api/blob/abc123/src/a.ts#L12");
    fireEvent.click(screen.getByRole("button", { name: "Tree" }));
    expect(screen.getByRole("link", { name: "src/a.ts:12" })).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Blast radius graph" })).toBeNull();
  });

  it("hides the switch when nothing is downstream", async () => {
    body = { ...BLAST, downstream: [] };
    renderBlast();
    await screen.findByText(/no downstream callers/);
    expect(screen.queryByRole("button", { name: "Graph" })).toBeNull();
  });

  it("keeps prior PRs reachable when nothing is downstream", async () => {
    body = { ...BLAST, downstream: [] };
    renderBlast();
    await screen.findByText(/no downstream callers found/);
    expect(screen.getByText("Prior PRs touching these files")).toBeTruthy();
  });

  it("keeps prior PRs reachable when the blast request fails", async () => {
    fetchMock.mockImplementationOnce(() => json({ error: { message: "boom" } }, 500));
    renderBlast();
    await screen.findByText("Could not load the blast radius");
    expect(screen.getByText("Prior PRs touching these files")).toBeTruthy();
  });
});
