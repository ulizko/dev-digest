import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { FindingRecord, PrFile, ReviewRecord, SmartDiffResponse } from "@devdigest/shared";
import messages from "../../../../../../../../messages/en/prReview.json";
import shell from "../../../../../../../../messages/en/shell.json";
import { DiffTab } from "./DiffTab";

const file = (path: string): PrFile => ({ path, additions: 2, deletions: 1, patch: null });
const entry = (path: string) => ({ path, additions: 2, deletions: 1, finding_lines: [] });

const PATCH = "@@ -1,2 +1,3 @@\n keep\n+const added = 1;\n tail";
const FILES = [file("README.md"), file("pnpm-lock.yaml"), { ...file("src/a.ts"), patch: PATCH }];

const finding = (over: Partial<FindingRecord> = {}): FindingRecord =>
  ({
    id: "f1",
    severity: "CRITICAL",
    category: "bug",
    title: "Bad thing",
    file: "src/a.ts",
    start_line: 2,
    end_line: 2,
    rationale: "why",
    confidence: 0.9,
    accepted_at: null,
    dismissed_at: null,
    ...over,
  }) as FindingRecord;
const reviewOf = (findings: FindingRecord[]): ReviewRecord =>
  ({ id: "r1", agent_id: "a1", kind: "review", findings }) as ReviewRecord;
let reviews: ReviewRecord[] = [];
const SMART: SmartDiffResponse = {
  groups: [
    { role: "core", files: [entry("src/a.ts")] },
    { role: "docs", files: [entry("README.md")] },
    { role: "boilerplate", files: [entry("pnpm-lock.yaml")] },
  ],
  split_suggestion: { too_big: false, total_lines: 9, proposed_splits: [] },
};

let smartStatus = 200;
const fetchMock = vi.fn((url: string, init?: RequestInit) => {
  const path = new URL(url).pathname;
  const action = path.match(/^\/findings\/(\w+)\/(accept|dismiss)$/);
  if (action && init?.method === "POST") {
    reviews = reviews.map((r) => ({
      ...r,
      findings: r.findings.map((f) =>
        f.id === action[1] ? { ...f, [action[2] === "accept" ? "accepted_at" : "dismissed_at"]: "2026-01-01" } : f,
      ),
    }));
    return json({ finding: reviews[0]!.findings[0] });
  }
  if (path === "/pulls/p1/smart-diff") return json(smartStatus === 200 ? SMART : { error: "boom" }, smartStatus);
  if (path === "/pulls/p1/comments") return json([]);
  if (path === "/pulls/p1/reviews") return json(reviews);
  throw new Error(`unexpected ${path}`);
});
const json = (b: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } }));

function renderTab() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ prReview: messages, shell }}>
        <DiffTab prId="p1" filesCount={3} files={FILES} />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return qc;
}

beforeEach(() => {
  smartStatus = 200;
  reviews = [];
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

  describe("findings", () => {
    const rowOf = (text: string) => screen.getByText(text).parentElement!;

    it("shows the dot and the group count, with the card right after its line", async () => {
      reviews = [reviewOf([finding()])];
      renderTab();
      expect(await screen.findByText("● 1")).toBeTruthy();
      expect(screen.getByLabelText("1 files with findings")).toBeTruthy();
      expect(screen.getByLabelText("Has findings")).toBeTruthy();
      const row = rowOf("const added = 1;");
      expect(row.getAttribute("data-finding-severity")).toBe("CRITICAL");
      expect(within(row).getByText("blocker")).toBeTruthy();
      expect(row.nextElementSibling!.textContent).toContain("Bad thing");
    });

    it("shows findings by default and hides them once the user toggles", async () => {
      reviews = [reviewOf([finding()])];
      renderTab();
      await screen.findByText("Bad thing");
      fireEvent.click(screen.getByRole("button", { name: /Hide comments \(1\)/ }));
      expect(screen.queryByText("Bad thing")).toBeNull();
      expect(screen.getByText("blocker")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: /Show comments \(1\)/ }));
      expect(screen.getByText("Bad thing")).toBeTruthy();
    });

    it("puts a finding whose line is not in the patch into the end block", async () => {
      reviews = [reviewOf([finding({ start_line: 99 })])];
      renderTab();
      expect(await screen.findByText("Findings outside the diff (1)")).toBeTruthy();
      expect(screen.getByText("Bad thing")).toBeTruthy();
      expect(screen.queryByText("blocker")).toBeNull();
    });

    it("keeps a dismissed finding muted, uncounted and without a bar", async () => {
      reviews = [reviewOf([finding({ dismissed_at: "2026-01-01" })])];
      renderTab();
      expect(await screen.findByText("Bad thing")).toBeTruthy();
      expect(screen.getByText("dismissed")).toBeTruthy();
      expect((document.querySelector('[data-finding-id="f1"]') as HTMLElement).style.opacity).toBe("0.6");
      expect(screen.queryByText(/^● /)).toBeNull();
      expect(screen.queryByLabelText("Has findings")).toBeNull();
      expect(screen.queryByText("blocker")).toBeNull();
      expect(document.querySelector("[data-finding-severity]")).toBeNull();
    });

    it("posts Accept and Dismiss and shows the refetched state", async () => {
      reviews = [reviewOf([finding()])];
      renderTab();
      await screen.findByText("Bad thing");
      fireEvent.click(screen.getByRole("button", { name: "Accept" }));
      await waitFor(() => expect(screen.getByText("accepted")).toBeTruthy());
      expect(fetchMock.mock.calls.some(([u, i]) => new URL(u).pathname === "/findings/f1/accept" && i?.method === "POST")).toBe(true);
      fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
      await waitFor(() => expect(screen.getByText("dismissed")).toBeTruthy());
      expect(fetchMock.mock.calls.some(([u, i]) => new URL(u).pathname === "/findings/f1/dismiss" && i?.method === "POST")).toBe(true);
    });

    it("shows the not-reviewed line and no counter before any review", async () => {
      renderTab();
      expect(await screen.findByText(/No review has run on this PR yet/)).toBeTruthy();
      expect(screen.queryByText(/^● /)).toBeNull();
    });

    it("drops the not-reviewed line after a zero-finding review and shows no zero counter", async () => {
      const qc = renderTab();
      await screen.findByText(/No review has run on this PR yet/);
      reviews = [reviewOf([])];
      await qc.invalidateQueries({ queryKey: ["reviews", "p1"] });
      await waitFor(() => expect(screen.queryByText(/No review has run on this PR yet/)).toBeNull());
      expect(screen.queryByText(/^● /)).toBeNull();
    });

    it("updates the counter and dot when reviews refetch, without a remount", async () => {
      const qc = renderTab();
      await screen.findByText(/No review has run on this PR yet/);
      reviews = [reviewOf([finding()])];
      await qc.invalidateQueries({ queryKey: ["reviews", "p1"] });
      expect(await screen.findByText("● 1")).toBeTruthy();
      expect(screen.getByLabelText("Has findings")).toBeTruthy();
      expect(screen.queryByText(/No review has run on this PR yet/)).toBeNull();
    });
  });
});
