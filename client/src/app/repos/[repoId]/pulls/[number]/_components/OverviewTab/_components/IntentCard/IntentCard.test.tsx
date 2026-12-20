import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { PrIntent, PrIntentResponse } from "@devdigest/shared";
import messages from "../../../../../../../../../../messages/en/intent.json";
import { IntentCard } from "./IntentCard";

const INTENT: PrIntent = {
  category: "feat",
  confidence: "low",
  intent: "Adds an intent layer so reviewers know why a PR exists.",
  in_scope: ["intent endpoint"],
  out_of_scope: [],
  sources: [
    { kind: "title", ref: "feat: intent", used: true, note: null },
    { kind: "external_link", ref: "example.com/doc", used: false, note: "not_fetched_policy" },
  ],
  warnings: ["no_description"],
  model: "deepseek/deepseek-v4-flash",
  cost_usd: 0.00021,
  head_sha: "h1",
  computed_at: "2026-12-20T10:00:00Z",
};

let current: PrIntentResponse;
const fetchMock = vi.fn((url: string, init?: RequestInit) => {
  const path = new URL(url).pathname;
  const method = init?.method ?? "GET";
  if (path === "/pulls/p1/intent" && method === "GET") return json(current);
  if (path === "/pulls/p1/intent" && method === "POST") return json({ intent: INTENT, stale: false });
  throw new Error(`unexpected ${method} ${path}`);
});
const json = (b: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } }));

function renderCard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ intent: messages }}>
        <IntentCard prId="p1" />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  current = { intent: INTENT, stale: false };
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("IntentCard", () => {
  it("renders category, confidence, summary, the not-fetched note and the warning", async () => {
    renderCard();
    expect(await screen.findByText("Feature")).toBeTruthy();
    expect(screen.getByText("Low confidence")).toBeTruthy();
    expect(screen.getByText(INTENT.intent)).toBeTruthy();
    expect(screen.getByText("(not fetched: external link)")).toBeTruthy();
    expect(screen.getByText(/no useful description/)).toBeTruthy();
    expect(screen.getByText(/\$0\.0002/)).toBeTruthy();
    expect(screen.queryByText("Out of scope")).toBeNull();
    expect(screen.queryByText(/Stale/)).toBeNull();
  });

  it("computes from the empty state and shows the result", async () => {
    current = { intent: null, stale: false };
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: "Compute" }));
    expect(await screen.findByText("Feature")).toBeTruthy();
    expect(fetchMock.mock.calls.some(([u, i]) => i?.method === "POST" && u.endsWith("/pulls/p1/intent"))).toBe(true);
  });

  it("shows the stale badge", async () => {
    current = { intent: INTENT, stale: true };
    renderCard();
    await waitFor(() => expect(screen.getByText(/Stale/)).toBeTruthy());
  });
});
