import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import React from "react";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { PrBrief, PrBriefResponse } from "@devdigest/shared";
import { useGenerateBrief, usePrBrief } from "./brief";
import { usePullDetail } from "./core";

const brief = (summary: string): PrBrief => ({
  summary,
  risks: [],
  review_focus: [],
  notes: [],
  head_sha: "h1",
  model: "m",
  generated_at: "2026-12-22T10:00:00Z",
  cost_usd: null,
  tokens_in: null,
  tokens_out: null,
});

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

let stored: PrBriefResponse;
let calls: string[];
let answerPost: (r: Response) => void;
let holdGet: Promise<void> | null;

beforeEach(() => {
  stored = { brief: null, outdated: false };
  calls = [];
  holdGet = null;
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname;
    const method = init?.method ?? "GET";
    calls.push(`${method} ${path}`);
    if (method === "POST") return new Promise<Response>((resolve) => (answerPost = resolve));
    await holdGet;
    return json(path === "/pulls/p1/brief" ? stored : {});
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function setup() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return { wrapper };
}
const useBoth = (headSha: string) => ({ query: usePrBrief("p1", headSha), gen: useGenerateBrief("p1") });
const count = (call: string) => calls.filter((c) => c === call).length;

describe("brief hooks", () => {
  it("asks for the PR detail again on reopening, and a new head refetches the brief", async () => {
    const { wrapper } = setup();
    const first = renderHook(() => usePullDetail("p1"), { wrapper });
    await waitFor(() => expect(first.result.current.data).toBeDefined());
    first.unmount();
    renderHook(() => usePullDetail("p1"), { wrapper });
    await waitFor(() => expect(count("GET /pulls/p1")).toBe(2));

    const b = renderHook(({ sha }) => usePrBrief("p1", sha), { wrapper, initialProps: { sha: "h1" } });
    await waitFor(() => expect(b.result.current.data).toEqual(stored));
    stored = { brief: brief("old"), outdated: true };
    b.rerender({ sha: "h2" });
    await waitFor(() => expect(b.result.current.data).toEqual(stored));
    expect(count("GET /pulls/p1/brief")).toBe(2);
  });

  it("stays pending until the stored brief is read, and ignores a late answer", async () => {
    const { wrapper } = setup();
    const h = renderHook(({ sha }) => useBoth(sha), { wrapper, initialProps: { sha: "h1" } });
    await waitFor(() => expect(h.result.current.query.data).toEqual(stored));
    act(() => h.result.current.gen.generate());
    await waitFor(() => expect(h.result.current.gen.pending).toBe(true));
    h.rerender({ sha: "h2" });

    stored = { brief: brief("new"), outdated: true };
    let release!: () => void;
    holdGet = new Promise<void>((r) => (release = r));
    await act(async () => answerPost(json({ brief: brief("new"), outdated: false })));
    expect(h.result.current.gen.pending).toBe(true);
    await act(async () => release());
    await waitFor(() => expect(h.result.current.gen.pending).toBe(false));
    expect(h.result.current.query.data).toEqual(stored);
  });

  it("keeps pending and error over an unmount, and reads the stored brief again after an error", async () => {
    const { wrapper } = setup();
    const first = renderHook(() => useBoth("h1"), { wrapper });
    await waitFor(() => expect(first.result.current.query.data).toBeDefined());
    act(() => first.result.current.gen.generate());
    await waitFor(() => expect(first.result.current.gen.pending).toBe(true));
    first.unmount();

    const second = renderHook(() => useBoth("h1"), { wrapper });
    expect(second.result.current.gen.pending).toBe(true);
    const reads = count("GET /pulls/p1/brief");
    await act(async () => answerPost(json({ error: { code: "brief_timeout", message: "late" } }, 504)));
    await waitFor(() => expect(second.result.current.gen.error).toMatchObject({ code: "brief_timeout" }));
    expect(count("GET /pulls/p1/brief")).toBe(reads + 1);
    second.unmount();

    const third = renderHook(() => useGenerateBrief("p1"), { wrapper });
    expect(third.result.current.error).toMatchObject({ code: "brief_timeout" });
  });
});
