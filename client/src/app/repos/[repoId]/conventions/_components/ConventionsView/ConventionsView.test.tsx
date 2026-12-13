import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { ConventionCandidate } from "@devdigest/shared";
import messages from "../../../../../../../messages/en/conventions.json";

vi.mock("../../../../../../components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
const notifyInfo = vi.fn();
vi.mock("../../../../../../lib/toast", () => ({ notify: { info: (m: string) => notifyInfo(m), success: vi.fn() } }));

import { ConventionsView } from "./ConventionsView";

const CANDIDATE: ConventionCandidate = {
  id: "c1",
  rule: "Use named exports",
  evidence_path: "src/a.ts",
  evidence_snippet: "export function a() {}",
  evidence_location: null,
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
  notifyInfo.mockReset();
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

  it("says so when a scan finds nothing grounded", async () => {
    routes["GET /repos/r1/conventions"] = () => json([]);
    routes["POST /repos/r1/conventions/extract"] = () => json([]);
    renderView();
    fireEvent.click(await screen.findByRole("button", { name: "Run extraction" }));
    await vi.waitFor(() =>
      expect(notifyInfo).toHaveBeenCalledWith("No conventions with verifiable evidence found — try Re-scan."),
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

  it("keeps Accept as Skill disabled while loading and while nothing is accepted", async () => {
    let resolve!: (r: Response) => void;
    routes["GET /repos/r1/conventions"] = () => new Promise((r) => (resolve = r));
    renderView();
    const open = () => screen.getByRole("button", { name: "Accept as Skill (0)" }) as HTMLButtonElement;
    expect(open().disabled).toBe(true);
    resolve(new Response(JSON.stringify([CANDIDATE]), { status: 200 }));
    await screen.findByText("Use named exports");
    expect(open().disabled).toBe(true);
  });

  it("opens the skill modal with only the accepted rules", async () => {
    const accepted = { ...CANDIDATE, id: "c2", rule: "Prefer early returns", accepted: true };
    routes["GET /repos/r1/conventions"] = () => json([accepted, CANDIDATE]);
    renderView();
    fireEvent.click(await screen.findByRole("button", { name: "Accept as Skill (1)" }));
    const body = (screen.getByRole("textbox", { name: "Skill body" }) as HTMLTextAreaElement).value;
    expect(body).toContain("Prefer early returns");
    expect(body).not.toContain("Use named exports");
  });

  it("shows an error when the list fails to load", async () => {
    routes["GET /repos/r1/conventions"] = () => json({ error: { message: "boom" } }, 500);
    renderView();
    expect(await screen.findByText("Could not load conventions.")).toBeTruthy();
  });
});
