import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { FindingRecord, PrFile, ReviewRecord, SmartDiffResponse } from "@devdigest/shared";
import { IntlProvider } from "@/test/intl";
import type { DiffTarget } from "@/components/diff-viewer";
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
let smartOverride: (() => Promise<Response>) | null = null;
const scrolled = vi.fn();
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
  if (path === "/pulls/p1/smart-diff" && smartOverride) return smartOverride();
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
      <IntlProvider>
        <DiffTab prId="p1" filesCount={3} files={FILES} />
      </IntlProvider>
    </QueryClientProvider>,
  );
  return qc;
}

beforeEach(() => {
  smartStatus = 200;
  smartOverride = null;
  scrolled.mockReset();
  Element.prototype.scrollIntoView = scrolled;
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

  describe("jump target", () => {
    const big = { ...file("src/big.ts"), additions: 300, patch: "@@ -0,0 +1,2 @@\n+first\n+second" };
    const docs = { ...file("README.md"), patch: "@@ -1,1 +1,2 @@\n title\n+read me" };
    const gone = { ...file("src/gone.ts"), additions: 0, patch: "@@ -4,3 +3,1 @@\n stay\n-old five\n-old six" };
    const all = [docs, big, gone];
    const smart = (coreFiles: PrFile[], docFiles: PrFile[]): SmartDiffResponse => ({
      ...SMART,
      groups: [
        { role: "core", files: coreFiles.map((f) => entry(f.path)) },
        { role: "docs", files: docFiles.map((f) => entry(f.path)) },
      ],
    });
    const answer = (s: SmartDiffResponse) => () => json(s);

    function mount(target: DiffTarget, files: PrFile[] = all, qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })) {
      const tree = (list: PrFile[]) => (
        <QueryClientProvider client={qc}>
          <IntlProvider>
            <DiffTab prId="p1" filesCount={list.length} files={list} target={target} />
          </IntlProvider>
        </QueryClientProvider>
      );
      const view = render(tree(files));
      return { qc, update: (list: PrFile[]) => view.rerender(tree(list)) };
    }
    const scrollTarget = () => scrolled.mock.instances[0] as HTMLElement;
    const current = () => [...document.querySelectorAll("[aria-current]")];
    const original = () => fireEvent.click(screen.getByRole("button", { name: "Original order" }));

    beforeEach(() => {
      smartOverride = answer(smart([big, gone], [docs]));
    });

    it("opens the collapsed group, marks only the target and scrolls to its line once, then keeps it on an order toggle", async () => {
      mount({ path: "README.md", line: 2 });
      const card = await screen.findByRole("group", { name: "README.md" });
      expect(current()).toEqual([card]);
      expect(document.activeElement).toBe(card);
      expect(scrolled).toHaveBeenCalledTimes(1);
      expect(scrollTarget().textContent).toContain("read me");
      expect(scrollTarget().textContent).not.toContain("title");

      original();
      expect(current()).toEqual([screen.getByRole("group", { name: "README.md" })]);
      expect(screen.getByText("read me")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Smart order" }));
      expect(screen.getByText("read me")).toBeTruthy();
      expect(scrolled).toHaveBeenCalledTimes(1);
    });

    it.each(["smart", "original"])("opens a file over 200 lines and scrolls to its line in %s order", async (order) => {
      // "original" first mounts in smart order, so the toggle must happen before the diff answers.
      if (order === "original") smartOverride = () => new Promise<Response>(() => {});
      mount({ path: "src/big.ts", line: 2 });
      if (order === "original") original();
      await screen.findByText("second");
      expect(scrolled).toHaveBeenCalledTimes(1);
      expect(scrollTarget().textContent).toContain("second");
      expect(current()).toHaveLength(1);
    });

    it("finds the old number in a file that only deletes", async () => {
      mount({ path: "src/gone.ts", line: 6 });
      await screen.findByText("old six");
      expect(scrollTarget().textContent).toContain("old six");
    });

    it.each([
      ["no line", { path: "README.md" }],
      ["a line that is not shown", { path: "README.md", line: 40 }],
    ])("scrolls to the top of the file for %s", async (_name, target) => {
      mount(target);
      const card = await screen.findByRole("group", { name: "README.md" });
      expect(scrollTarget()).toBe(card);
    });

    it("scrolls to the top of a file without diff text", async () => {
      mount({ path: "src/a.bin", line: 1 }, [file("src/a.bin")]);
      const card = await screen.findByRole("group", { name: "src/a.bin" });
      expect(within(card).getByText(/No diff/i)).toBeTruthy();
      expect(scrollTarget()).toBe(card);
    });

    it("waits for a refetch when the cached groups are old", async () => {
      const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
      qc.setQueryData(["smart-diff", "p1"], smart([big, gone, docs], []));
      mount({ path: "README.md" }, all, qc);
      expect(screen.queryByText("README.md")).toBeNull();
      const card = await screen.findByRole("group", { name: "README.md" });
      expect(screen.getByRole("button", { name: /Docs/, expanded: true })).toBeTruthy();
      expect(card).toBeTruthy();
      expect(scrolled).toHaveBeenCalledTimes(1);
    });

    it("says a file is not in the diff, then jumps into the collapsed group once a refresh adds it", async () => {
      const view = mount({ path: "README.md" }, [big]);
      expect(screen.getByRole("status").textContent).toBe("File not in this PR's diff");
      await screen.findByText("Core logic");
      expect(scrolled).not.toHaveBeenCalled();
      expect(current()).toHaveLength(0);

      view.update(all);
      await screen.findByRole("group", { name: "README.md" });
      expect(screen.queryByRole("status")).toBeNull();
      expect(scrolled).toHaveBeenCalledTimes(1);
    });
  });
});
