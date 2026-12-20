import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { PrFile, SmartDiffResponse } from "@devdigest/shared";
import messages from "../../../../../../../../messages/en/prReview.json";
import { DiffTab } from "./DiffTab";

const file = (path: string): PrFile => ({ path, additions: 2, deletions: 1, patch: null });
const entry = (path: string) => ({ path, additions: 2, deletions: 1, finding_lines: [] });

const FILES = [file("README.md"), file("pnpm-lock.yaml"), file("src/a.ts")];
const SMART: SmartDiffResponse = {
  groups: [
    { role: "core", files: [entry("src/a.ts")] },
    { role: "docs", files: [entry("README.md")] },
    { role: "boilerplate", files: [entry("pnpm-lock.yaml")] },
  ],
  split_suggestion: { too_big: false, total_lines: 9, proposed_splits: [] },
};

let smartStatus = 200;
const fetchMock = vi.fn((url: string) => {
  const path = new URL(url).pathname;
  if (path === "/pulls/p1/smart-diff") return json(smartStatus === 200 ? SMART : { error: "boom" }, smartStatus);
  if (path === "/pulls/p1/comments") return json([]);
  if (path === "/pulls/p1/reviews") return json([]);
  throw new Error(`unexpected ${path}`);
});
const json = (b: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } }));

function renderTab() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ prReview: messages, shell: { diffViewer: { noChangedFiles: "none" } } }}>
        <DiffTab prId="p1" filesCount={3} files={FILES} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  smartStatus = 200;
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("DiffTab", () => {
  it("renders role groups in server order with the summed stats", async () => {
    renderTab();
    await screen.findByText("Core logic");
    const labels = ["Core logic", "Docs", "Boilerplate"].map((l) => screen.getByText(l));
    expect(labels[0]!.compareDocumentPosition(labels[1]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(labels[1]!.compareDocumentPosition(labels[2]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByText(/\+6/)).toBeTruthy();
    expect(screen.getByText(/−3/)).toBeTruthy();
  });

  it("keeps docs and boilerplate collapsed until clicked", async () => {
    renderTab();
    await screen.findByText("Core logic");
    expect(screen.getByText("src/a.ts")).toBeTruthy();
    expect(screen.queryByText("README.md")).toBeNull();
    expect(screen.queryByText("pnpm-lock.yaml")).toBeNull();
    fireEvent.click(screen.getByText("Boilerplate"));
    expect(screen.getByText("pnpm-lock.yaml")).toBeTruthy();
    expect(screen.queryByText("README.md")).toBeNull();
  });

  it("shows GitHub order in Original order", async () => {
    renderTab();
    await screen.findByText("Core logic");
    fireEvent.click(screen.getByRole("button", { name: "Original order" }));
    expect(screen.getByRole("button", { name: "Original order" }).getAttribute("aria-pressed")).toBe("true");
    const paths = FILES.map((f) => screen.getByText(f.path));
    expect(paths[0]!.compareDocumentPosition(paths[1]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(paths[1]!.compareDocumentPosition(paths[2]!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.queryByText("Core logic")).toBeNull();
  });

  it("shows an error in Smart order while Original order still works", async () => {
    smartStatus = 500;
    renderTab();
    expect(await screen.findByRole("alert")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Original order" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("src/a.ts")).toBeTruthy();
  });
});
