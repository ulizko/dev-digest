import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { ConventionCandidate } from "@devdigest/shared";
import messages from "../../../../../../../messages/en/conventions.json";

vi.mock("../../../../../../components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import { ConventionsView } from "./ConventionsView";

const CANDIDATE: ConventionCandidate = {
  id: "c1",
  rule: "Use named exports",
  evidence_path: "src/a.ts",
  evidence_snippet: "export function a() {}",
  confidence: 0.91,
  accepted: false,
};

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));

type Route = (init?: RequestInit) => Promise<Response>;
let routes: Record<string, Route>;
const fetchMock = vi.fn((url: string, init?: RequestInit) => {
  const key = `${init?.method ?? "GET"} ${new URL(url).pathname}`;
  const route = routes[key];
  if (!route) throw new Error(`unexpected ${key}`);
  return route(init);
});

function renderView() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ conventions: messages }}>
        <ConventionsView repoId="r1" repoName="acme/payments-api" />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  routes = {};
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("ConventionsView", () => {
  it("offers extraction when nothing was extracted yet", async () => {
    routes["GET /repos/r1/conventions"] = () => json([]);
    routes["POST /repos/r1/conventions/extract"] = () => json([CANDIDATE]);
    renderView();
    expect(await screen.findByText("No conventions extracted yet")).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Run extraction" })[0]!);
    expect(await screen.findByText("Use named exports")).toBeTruthy();
    expect(fetchMock.mock.calls.some(([url, init]) => init?.method === "POST" && url.endsWith("/repos/r1/conventions/extract"))).toBe(
      true,
    );
  });

  it("offers a re-scan once candidates exist", async () => {
    routes["GET /repos/r1/conventions"] = () => json([CANDIDATE]);
    renderView();
    expect(await screen.findByRole("button", { name: "Re-scan" })).toBeTruthy();
    expect(screen.getByText("acme/payments-api")).toBeTruthy();
  });

  it("disables the scan button while scanning", async () => {
    routes["GET /repos/r1/conventions"] = () => json([CANDIDATE]);
    routes["POST /repos/r1/conventions/extract"] = () => new Promise(() => {});
    renderView();
    fireEvent.click(await screen.findByRole("button", { name: "Re-scan" }));
    const scanning = (await screen.findByRole("button", { name: "Scanning…" })) as HTMLButtonElement;
    expect(scanning.disabled).toBe(true);
  });

  it("shows an error when the list fails to load", async () => {
    routes["GET /repos/r1/conventions"] = () => json({ error: { message: "boom" } }, 500);
    renderView();
    expect(await screen.findByText("Could not load conventions.")).toBeTruthy();
  });
});
