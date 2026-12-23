import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { PrBrief, PrBriefResponse, ReviewRecord } from "@devdigest/shared";
import { IntlProvider } from "@/test/intl";
import { IntentCard } from "../IntentCard";
import { PrBriefCard } from "./PrBriefCard";

const brief = (over: Partial<PrBrief> = {}): PrBrief => ({
  summary: "Adds rate limiting to stop abuse.",
  risks: [
    { kind: "security", title: "Auth surface", explanation: "Touches auth.", severity: "high", file_refs: ["src/auth.ts", "src/b.ts"] },
    { kind: "deps", title: "New dependency", explanation: "Adds ioredis.", severity: "medium", file_refs: ["package.json"] },
    { kind: "perf", title: "Round trip", explanation: "One per request.", severity: "low", file_refs: ["src/limit.ts"] },
  ],
  review_focus: [
    { file: "src/z.ts", line: 12, reason: "read me first" },
    { file: "src/a.ts", line: 3, reason: "then me" },
  ],
  notes: [],
  head_sha: "h1",
  model: "m",
  generated_at: "2026-12-22T10:00:00Z",
  cost_usd: 0.014,
  tokens_in: 8200,
  tokens_out: 1300,
  ...over,
});

const review = (id: string, over: Partial<ReviewRecord>): ReviewRecord => ({
  id,
  pr_id: "p1",
  agent_id: id,
  run_id: null,
  agent_name: id,
  kind: "review",
  verdict: "request_changes",
  summary: "ignored",
  score: 80,
  model: null,
  created_at: "2026-12-20T10:00:00Z",
  findings: [],
  ...over,
});

const json = (b: unknown, status = 200) =>
  new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } });

let stored: PrBriefResponse;
let reviews: ReviewRecord[];
let loadStatus: number;
let posts: number;
let post: () => Promise<Response>;
const onOpenFile = vi.fn();

beforeEach(() => {
  stored = { brief: brief(), outdated: false };
  reviews = [];
  loadStatus = 200;
  posts = 0;
  post = async () => json(stored);
  onOpenFile.mockReset();
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname;
    if (path === "/pulls/p1/brief" && init?.method === "POST") {
      posts++;
      return post();
    }
    if (path === "/pulls/p1/brief") return loadStatus === 200 ? json(stored) : json({ error: { message: "boom" } }, loadStatus);
    if (path === "/pulls/p1/reviews") return json(reviews);
    if (path === "/pulls/p1/intent") return json({ intent: null, stale: false });
    throw new Error(`unexpected ${path}`);
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderCard() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <IntlProvider>
        <PrBriefCard
          prId="p1"
          headSha="h1"
          intent={<IntentCard prId="p1" />}
          blast={<div>blast slot</div>}
          onOpenFile={onOpenFile}
        />
      </IntlProvider>
    </QueryClientProvider>,
  );
}
const button = (name: string | RegExp) => screen.getByRole("button", { name });
const before = (a: Node, b: Node) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);

describe("PrBriefCard", () => {
  it("offers Generate with no brief, shows a skeleton, then the generated brief", async () => {
    stored = { brief: null, outdated: false };
    let finish!: () => void;
    post = () =>
      new Promise((resolve) => {
        finish = () => {
          stored = { brief: brief(), outdated: false };
          resolve(json(stored));
        };
      });
    renderCard();
    const generate = await screen.findByRole("button", { name: "Generate brief" });
    expect(screen.getByText("blast slot")).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Compute" })).toBeTruthy();
    expect(screen.queryByText("Risk areas")).toBeNull();

    fireEvent.click(generate);
    expect(await screen.findByRole("status", { name: "Generating brief" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Generate brief" })).toBeNull();
    expect(screen.getByText("blast slot")).toBeTruthy();

    finish();
    expect(await screen.findByText("Adds rate limiting to stop abuse.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Compute" })).toBeTruthy();
    expect(screen.getByText("blast slot")).toBeTruthy();
    expect(posts).toBe(1);
  });

  it("shows a stored brief: severities, paths, expanding, focus order, cost and tokens, without a model call", async () => {
    stored.brief!.risks.reverse();
    renderCard();
    await screen.findByText("Adds rate limiting to stop abuse.");

    const titles = ["Auth surface", "New dependency", "Round trip"].map((n) => screen.getByText(n));
    expect(before(titles[0]!, titles[1]!) && before(titles[1]!, titles[2]!)).toBe(true);
    const colors = ["High severity", "Medium severity", "Low severity"].map(
      (name) => screen.getByRole("img", { name }).style.color,
    );
    expect(colors).toEqual(["var(--crit)", "var(--warn)", "var(--text-muted)"]);

    const auth = button(/Auth surface/);
    expect(auth.getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("Touches auth.")).toBeNull();
    fireEvent.click(auth);
    expect(screen.getByText("Touches auth.")).toBeTruthy();

    fireEvent.click(button("src/b.ts"));
    expect(onOpenFile).toHaveBeenLastCalledWith({ path: "src/b.ts" });
    expect(before(button("src/z.ts:12"), button("src/a.ts:3"))).toBe(true);
    expect(screen.getByText(/read me first/)).toBeTruthy();
    fireEvent.click(button("src/a.ts:3"));
    expect(onOpenFile).toHaveBeenLastCalledWith({ path: "src/a.ts", line: 3 });

    expect(screen.getByText("Cost: $0.014")).toBeTruthy();
    expect(screen.getByText("Input tokens: 8,200")).toBeTruthy();
    expect(screen.getByText("Output tokens: 1,300")).toBeTruthy();
    expect(screen.queryByText("outdated")).toBeNull();
    expect(posts).toBe(0);
  });

  it("shows empty lists, an outdated label and 'not reported' for each unknown value", async () => {
    stored = { brief: brief({ risks: [], review_focus: [], cost_usd: null, tokens_in: null, tokens_out: null }), outdated: true };
    renderCard();
    expect(await screen.findByText("outdated")).toBeTruthy();
    expect(screen.getByText("No notable risks flagged.")).toBeTruthy();
    expect(screen.getByText("No places to read first.")).toBeTruthy();
    expect(screen.getByText("Cost: not reported")).toBeTruthy();
    expect(screen.getByText("Input tokens: not reported")).toBeTruthy();
    expect(screen.getByText("Output tokens: not reported")).toBeTruthy();
  });

  it("names every missing or cut fact", async () => {
    stored.brief!.notes = [
      { about: "intent", what: "missing" },
      { about: "intent", what: "other_commit" },
      { about: "blast", what: "missing" },
      { about: "blast", what: "incomplete" },
      { about: "documents", what: "no_review" },
      { about: "documents", what: "none_attached" },
      { about: "documents", what: "shortened", path: "docs/a.md" },
      { about: "documents", what: "omitted_budget", path: "docs/b.md" },
      { about: "documents", what: "unusable", path: "docs/c.md" },
      { about: "description", what: "shortened" },
      { about: "intent", what: "omitted_budget" },
      { about: "callers", what: "omitted_budget", count: 4 },
      { about: "files", what: "omitted_budget", count: 5 },
      { about: "line_ranges", what: "omitted_budget", count: 6 },
      { about: "symbols", what: "omitted_budget", count: 7 },
    ];
    renderCard();
    const list = await screen.findByRole("list", { name: "What this brief is missing" });
    expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "Intent was missing.",
      "The Intent used was made for another commit.",
      "The Blast radius map was missing.",
      "The Blast radius map was incomplete.",
      "No project documents were used: no existing agent has a stored review of this PR.",
      "No project documents were used: the agents that reviewed this PR have none attached.",
      "Document shortened: docs/a.md",
      "Document left out to fit the budget: docs/b.md",
      "Document left out as unusable: docs/c.md",
      "The PR description was shortened.",
      "Intent was left out to fit the budget.",
      "Callers left out to fit the budget: 4",
      "Files left out to fit the budget: 5",
      "Changed line ranges left out to fit the budget: 6",
      "Changed symbols left out to fit the budget: 7",
    ]);
  });

  it("keeps the old brief on screen while refreshing", async () => {
    let finish!: () => void;
    post = () => new Promise((resolve) => (finish = () => resolve(json(stored))));
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: "Refresh brief" }));
    await waitFor(() => expect((button("Refresh brief") as HTMLButtonElement).disabled).toBe(true));
    expect(screen.getByText("Adds rate limiting to stop abuse.")).toBeTruthy();
    expect(screen.queryByRole("status", { name: "Generating brief" })).toBeNull();
    stored = { brief: brief({ summary: "Second brief." }), outdated: false };
    finish();
    expect(await screen.findByText("Second brief.")).toBeTruthy();
    expect(posts).toBe(1);
  });

  it.each([
    [502, "brief_provider_unavailable", "The model provider is unavailable."],
    [422, "brief_no_api_key", "No API key is set for the Risk Brief provider. Add it in Settings."],
    [502, "brief_invalid_answer", "The model returned an invalid answer."],
    [504, "brief_timeout", "The generation took longer than the time limit."],
    [500, "brief_not_saved", "The brief could not be saved."],
    [409, "brief_in_progress", "A brief for this PR is already being generated"],
    [429, "anything", "Too many requests. Wait a minute and try again."],
    [500, "brief_failed", "Something went wrong."],
  ])("shows the reason of a %i %s with Retry, above the kept brief", async (status, code, text) => {
    post = async () => json({ error: { code, message: "raw" } }, status);
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: "Refresh brief" }));
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText(text)).toBeTruthy();
    expect(screen.getByText("Adds rate limiting to stop abuse.")).toBeTruthy();
    fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));
    await waitFor(() => expect(posts).toBe(2));
  });

  it("shows a load error with Retry in place of Generate", async () => {
    loadStatus = 500;
    stored = { brief: null, outdated: false };
    renderCard();
    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("Couldn't load the brief")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Generate brief" })).toBeNull();
    loadStatus = 200;
    fireEvent.click(within(alert).getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("button", { name: "Generate brief" })).toBeTruthy();
  });

  it("shows the lowest-scored latest review above the summary", async () => {
    const finding = (severity: string, dismissed_at: string | null = null) =>
      ({ severity, dismissed_at }) as ReviewRecord["findings"][number];
    reviews = [
      review("noscore", { agent_id: "c", score: null, created_at: "2026-12-21T10:00:00Z" }),
      review("noscore-old", { agent_id: "c", score: 1 }),
      review("fine", { agent_id: "a", score: 90, created_at: "2026-12-21T09:00:00Z" }),
      review("worse-but-old", { agent_id: "a", score: 10, created_at: "2026-12-19T10:00:00Z" }),
      review("tie-old", { agent_id: "b", score: 61 }),
      review("Winner", {
        agent_id: "d",
        score: 61,
        created_at: "2026-12-21T08:00:00Z",
        findings: [finding("CRITICAL"), finding("CRITICAL", "2026-12-21"), finding("WARNING")],
      }),
    ];
    renderCard();
    const agent = await screen.findByText("Winner");
    expect(screen.getByText("Request changes")).toBeTruthy();
    expect(screen.getByText("3 findings · 1 blockers")).toBeTruthy();
    expect(screen.getByText("61")).toBeTruthy();
    expect(before(agent, screen.getByText("Adds rate limiting to stop abuse."))).toBe(true);
  });

  it.each([
    ["no review", [] as ReviewRecord[]],
    [
      "a latest review without a score",
      [
        review("new", { agent_id: "a", score: null, created_at: "2026-12-21T10:00:00Z" }),
        review("old", { agent_id: "a", score: 40 }),
      ],
    ],
  ])("shows no verdict or score with %s", async (_name, list) => {
    reviews = list;
    renderCard();
    await screen.findByText("Adds rate limiting to stop abuse.");
    expect(button("Refresh brief")).toBeTruthy();
    expect(screen.queryByText("PR SCORE")).toBeNull();
    expect(screen.queryByText("Request changes")).toBeNull();
  });

  it("shows model text as plain text", async () => {
    const evil = "<img src=x onerror=alert(1)> [link](http://evil.test)";
    stored.brief = brief({
      summary: `summary ${evil}`,
      risks: [{ kind: "k", title: `title ${evil}`, explanation: `why ${evil}`, severity: "high", file_refs: [`path ${evil}`] }],
      review_focus: [{ file: `file ${evil}`, line: 1, reason: `reason ${evil}` }],
    });
    renderCard();
    fireEvent.click(await screen.findByRole("button", { name: /title </ }));
    for (const prefix of ["summary", "title", "why", "path", "reason"]) {
      expect(screen.getByText(new RegExp(`${prefix} <img`))).toBeTruthy();
    }
    expect(document.querySelector("img, a")).toBeNull();
  });
});
