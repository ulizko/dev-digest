import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { IntlProvider } from "@/test/intl";
import PRDetailPage from "./page";

const nav = vi.hoisted(() => ({ query: "", listeners: new Set<() => void>() }));
const go = (url: string) => {
  nav.query = url.split("?")[1] ?? "";
  nav.listeners.forEach((l) => l());
};

vi.mock("next/navigation", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    useParams: () => ({ repoId: "r1", number: "7" }),
    useRouter: () => ({ replace: go, push: go }),
    useSearchParams: () =>
      new URLSearchParams(
        useSyncExternalStore(
          (l) => {
            nav.listeners.add(l);
            return () => nav.listeners.delete(l);
          },
          () => nav.query,
        ),
      ),
  };
});
vi.mock("../../../../../components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <main>{children}</main>,
}));
vi.mock("../../../../../lib/repo-context", () => ({
  useActiveRepo: () => ({ activeRepo: null }),
  useRepoNotFound: () => false,
}));
vi.mock("../../../../../lib/confirm", () => ({ useConfirm: () => async () => false }));

const pr = {
  id: "p1",
  number: 7,
  title: "Rate limit",
  author: "a",
  branch: "f",
  base: "main",
  head_sha: "h1",
  status: "open",
  additions: 1,
  deletions: 0,
  files_count: 1,
  body: null,
  files: [{ path: "src/a.ts", additions: 1, deletions: 0, patch: "@@ -0,0 +1,1 @@\n+const a = 1;" }],
  commits: [],
};
const brief = {
  summary: "Summary.",
  risks: [{ kind: "k", title: "Risk one", explanation: "e", severity: "low", file_refs: ["src/a.ts", "lib/map-only.ts"] }],
  review_focus: [{ file: "src/a.ts", line: 1, reason: "start here" }],
  notes: [],
  head_sha: "h1",
  model: "m",
  generated_at: "2026-12-22T10:00:00Z",
  cost_usd: null,
  tokens_in: null,
  tokens_out: null,
};
const bodies: Record<string, unknown> = {
  "/repos/r1/pulls": [pr],
  "/pulls/p1": pr,
  "/pulls/p1/brief": { brief, outdated: false },
  "/pulls/p1/intent": { intent: null, stale: false },
  "/pulls/p1/blast": { changed_symbols: [], downstream: [], summary: "", sha: null, degraded: false, reason: null },
  "/pulls/p1/prior-prs": { history: [] },
  "/pulls/p1/smart-diff": {
    groups: [{ role: "core", files: [{ path: "src/a.ts", additions: 1, deletions: 0, finding_lines: [] }] }],
    split_suggestion: { too_big: false, total_lines: 1, proposed_splits: [] },
  },
};

beforeEach(() => {
  nav.query = "";
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const path = new URL(url).pathname;
    const body = init?.method === "POST" ? { pr_id: "p1", runs: [], reviews: [] } : (bodies[path] ?? []);
    return new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function renderPage() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <IntlProvider>
        <PRDetailPage />
      </IntlProvider>
    </QueryClientProvider>,
  );
}
const tab = (name: RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const fromBrief = async (name: string) => fireEvent.click(await screen.findByRole("button", { name }));
const target = () => screen.findByRole("group", { name: "src/a.ts" });
const expectNoJump = async () => {
  await screen.findByText("const a = 1;");
  expect(document.querySelector("[aria-current='true']")).toBeNull();
  expect(screen.queryByText("File not in this PR's diff")).toBeNull();
};

describe("PR page: jumping from the brief", () => {
  it("opens the file from a Review focus item and from a risk path, and says when a file is not in the diff", async () => {
    renderPage();
    await fromBrief("src/a.ts:1");
    await target();
    tab(/Overview/);
    await fromBrief("src/a.ts");
    await target();
    tab(/Overview/);
    await fromBrief("lib/map-only.ts");
    expect(await screen.findByText("File not in this PR's diff")).toBeTruthy();
  });

  it("forgets the jump after leaving by a header tab, by starting a run or by a URL change", async () => {
    renderPage();
    await fromBrief("src/a.ts:1");
    await target();
    tab(/Overview/);
    tab(/Files changed/);
    await expectNoJump();

    tab(/Overview/);
    await fromBrief("src/a.ts:1");
    await target();
    tab(/Run Review/);
    fireEvent.click(await screen.findByText("Run all enabled agents"));
    tab(/Files changed/);
    await expectNoJump();

    tab(/Overview/);
    await fromBrief("lib/map-only.ts");
    await screen.findByText("File not in this PR's diff");
    act(() => go("/x?tab=findings"));
    act(() => go("/x?tab=diff"));
    await expectNoJump();
  });
});
