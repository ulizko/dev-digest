import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ProjectDocumentList } from "@devdigest/shared";
import { IntlProvider } from "@/test/intl";

vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import { ProjectContextView } from "./ProjectContextView";

const LIST: ProjectDocumentList = {
  folders: ["specs", "docs", "insights"],
  cloned: true,
  last_synced_at: new Date(Date.now() - 3 * 3_600_000).toISOString(),
  documents: [
    { path: "docs/Architecture.md", type: "docs", state: "usable", tokens: 1200, agent_count: 0 },
    { path: "e2e/docs/specs/login.md", type: "specs", state: "usable", tokens: 34, agent_count: 0 },
    { path: "insights/huge.md", type: "insights", state: "too_large", agent_count: 0 },
  ],
};

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
const fail = (status: number) => json({ error: { code: "x", message: "boom" } }, status);

let routes: Record<string, () => Promise<Response>>;
const fetchMock = vi.fn((url: string, init?: RequestInit) => {
  const { pathname, searchParams } = new URL(url);
  const path = searchParams.get("path");
  const key = `${init?.method ?? "GET"} ${pathname}${path ? `?path=${path}` : ""}`;
  const route = routes[key];
  if (!route) throw new Error(`unexpected ${key}`);
  return route();
});

const listRoute = "GET /repos/r1/context";

function renderView() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
  render(
    <QueryClientProvider client={qc}>
      <IntlProvider>
        <ProjectContextView repoId="r1" />
      </IntlProvider>
    </QueryClientProvider>,
  );
}

const row = (name: string) => screen.getByRole("button", { name: new RegExp(name) });
const filter = (text: string) =>
  fireEvent.change(screen.getByRole("searchbox", { name: "Filter documents by path" }), { target: { value: text } });

beforeEach(() => {
  routes = { [listRoute]: () => json(LIST) };
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("ProjectContextView", () => {
  it("shows a loading placeholder, then each document with name, folder, type and estimate", async () => {
    renderView();
    expect(screen.getByRole("progressbar", { name: "Loading documents" })).toBeTruthy();

    const items = within(await screen.findByRole("list", { name: "Documents" })).getAllByRole("button");
    expect(screen.queryByRole("progressbar")).toBeNull();
    expect(items.map((i) => i.textContent)).toEqual([
      "Architecture.mddocsdocs≈ 1,200 tokens",
      "login.mde2e/docs/specsspecs≈ 34 tokens",
      "huge.mdinsightsinsightsToo large (over 50,000 characters)",
    ]);
  });

  it("filters by path ignoring case and leaves the footer unchanged", async () => {
    renderView();
    await screen.findByRole("list", { name: "Documents" });
    const footer = screen.getByRole("contentinfo");
    const before = footer.textContent;
    expect(within(footer).getByText("3 documents")).toBeTruthy();
    expect(within(footer).getByText("≈ 1,234 tokens total")).toBeTruthy();
    expect(within(footer).getByText("Last synced 3 hours ago")).toBeTruthy();

    filter("DOCS/arch");
    expect(screen.getAllByRole("listitem")).toHaveLength(1);
    expect(row("Architecture.md")).toBeTruthy();
    expect(footer.textContent).toBe(before);

    filter("nothing-like-this");
    expect(screen.getByText("No matching documents")).toBeTruthy();
    expect(screen.queryByRole("listitem")).toBeNull();
    expect(footer.textContent).toBe(before);
  });

  it("says the last sync time is unknown", async () => {
    routes[listRoute] = () => json({ ...LIST, last_synced_at: undefined });
    renderView();
    expect(await screen.findByText("Last sync time unknown")).toBeTruthy();
  });

  it("names the configured folders when there are no documents", async () => {
    routes[listRoute] = () => json({ ...LIST, folders: ["adr", "rfc"], documents: [] });
    renderView();
    expect(await screen.findByText("No documents found")).toBeTruthy();
    expect(screen.getByText("No Markdown files were found under these folders: adr, rfc.")).toBeTruthy();
  });

  it("says the repository is not cloned, which differs from the empty state", async () => {
    routes[listRoute] = () => json({ folders: ["docs"], cloned: false, documents: [] });
    renderView();
    expect(await screen.findByText("Repository is not cloned")).toBeTruthy();
    expect(screen.queryByText("No documents found")).toBeNull();
    expect(screen.queryByRole("contentinfo")).toBeNull();
  });

  it("offers Retry after a load error and then shows the list", async () => {
    routes[listRoute] = () => fail(500);
    renderView();
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText("Couldn’t load documents")).toBeTruthy();

    routes[listRoute] = () => json(LIST);
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("list", { name: "Documents" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  const docRoute = `${listRoute}/document?path=docs/Architecture.md`;
  const usedBy = (agent_count: number) => () =>
    json({ ...LIST, documents: [{ ...LIST.documents[0]!, agent_count }] });
  const textAnswer = (text: string) => () =>
    json({ path: "docs/Architecture.md", state: "usable", text, tokens: Math.ceil(text.length / 4) });
  const open = async (name: string) => {
    await screen.findByRole("list", { name: "Documents" });
    fireEvent.click(row(name));
  };
  const preview = () => screen.getByRole("region", { name: "docs/Architecture.md" });

  it.each([
    [0, "Used by 0 agents"],
    [1, "Used by 1 agent"],
    [2, "Used by 2 agents"],
  ])("says how many agents use the selected document: %i", async (count, text) => {
    routes[listRoute] = usedBy(count);
    routes[docRoute] = textAnswer("");
    renderView();
    await open("Architecture.md");
    expect(screen.getByText(text)).toBeTruthy();
  });

  it("shows a changed agent count when the page is reopened within 30 s", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 30_000 } } });
    const page = () => (
      <QueryClientProvider client={qc}>
        <IntlProvider>
          <ProjectContextView repoId="r1" />
        </IntlProvider>
      </QueryClientProvider>
    );
    routes[listRoute] = usedBy(1);
    routes[docRoute] = textAnswer("");
    const first = render(page());
    await open("Architecture.md");
    expect(screen.getByText("Used by 1 agent")).toBeTruthy();
    first.unmount();

    routes[listRoute] = usedBy(2);
    render(page());
    await open("Architecture.md");
    expect(await screen.findByText("Used by 2 agents")).toBeTruthy();
  });

  it("renders the Markdown without scripts, event handlers or images", async () => {
    routes[docRoute] = textAnswer(
      '# Big picture\n\n<script>window.x=1</script>\n\n<b onclick="window.x=2">hi</b>\n\n![chart](https://evil.tld/x.png)',
    );
    renderView();
    await open("Architecture.md");

    expect(await screen.findByRole("heading", { name: "Big picture" })).toBeTruthy();
    expect(row("Architecture.md").getAttribute("aria-current")).toBe("true");
    expect(preview().querySelector("script, img, [onclick]")).toBeNull();
    expect(screen.getByTestId("md-image-placeholder").textContent).toBe("[image: chart] (https://evil.tld/x.png)");
    expect(fetchMock.mock.calls.some(([u]) => u.endsWith("?path=docs%2FArchitecture.md"))).toBe(true);
  });

  it("says when the selected document no longer exists", async () => {
    routes[docRoute] = () => fail(404);
    renderView();
    await open("Architecture.md");
    expect(await screen.findByText("Document not found")).toBeTruthy();
  });

  it("offers Retry when the document cannot be loaded", async () => {
    routes[docRoute] = () => fail(500);
    renderView();
    await open("Architecture.md");
    expect(await screen.findByText("Couldn’t load the document")).toBeTruthy();

    routes[docRoute] = textAnswer("# Back again");
    fireEvent.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("heading", { name: "Back again" })).toBeTruthy();
  });

  it("shows the limit for a too large document", async () => {
    routes[`${listRoute}/document?path=insights/huge.md`] = () =>
      json({ path: "insights/huge.md", state: "too_large" });
    renderView();
    await open("huge.md");
    expect(
      await screen.findByText("This document is too large to preview: over 50,000 characters."),
    ).toBeTruthy();
  });

  it("lists an empty document with 0 tokens and shows an empty preview", async () => {
    routes[listRoute] = () => json({ ...LIST, documents: [{ ...LIST.documents[0]!, tokens: 0 }] });
    routes[docRoute] = textAnswer("");
    renderView();
    await open("Architecture.md");
    expect(row("Architecture.md").textContent).toContain("≈ 0 tokens");
    await vi.waitFor(() => expect(screen.queryByRole("progressbar")).toBeNull());
    expect(preview().textContent).toBe("");
  });

  it("shows the new state when a changed or deleted document is reopened", async () => {
    routes[docRoute] = textAnswer("# First version");
    routes[`${listRoute}/document?path=insights/huge.md`] = () =>
      json({ path: "insights/huge.md", state: "too_large" });
    renderView();
    await open("Architecture.md");
    expect(await screen.findByRole("heading", { name: "First version" })).toBeTruthy();

    routes[docRoute] = textAnswer("# Second version");
    fireEvent.click(row("huge.md"));
    fireEvent.click(row("Architecture.md"));
    expect(await screen.findByRole("heading", { name: "Second version" })).toBeTruthy();

    routes[docRoute] = () => fail(404);
    fireEvent.click(row("huge.md"));
    fireEvent.click(row("Architecture.md"));
    expect(await screen.findByText("Document not found")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Second version" })).toBeNull();
  });

  const startRoute = "POST /repos/r1/resync";
  const pollRoute = "GET /repos/r1/resync/j1";
  const refreshButton = () => screen.getByRole("button", { name: "Refresh documents" });
  const names = () => screen.getAllByRole("listitem").map((li) => li.textContent?.split(".md")[0]);

  it("shows progress, keeps Refresh unavailable, then shows the updated list and open preview", async () => {
    routes[docRoute] = textAnswer("# First version");
    routes[startRoute] = () => json({ id: "j1", state: "running" }, 202);
    routes[pollRoute] = () => json({ id: "j1", state: "running" });
    renderView();
    await open("Architecture.md");
    await screen.findByRole("heading", { name: "First version" });

    fireEvent.click(refreshButton());
    expect(await screen.findByText("Updating the documents…")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Updating the documents…");
    expect(refreshButton().hasAttribute("disabled")).toBe(true);
    expect(screen.getAllByRole("listitem")).toHaveLength(3);

    routes[listRoute] = () =>
      json({
        ...LIST,
        documents: [LIST.documents[0]!, { path: "specs/new.md", type: "specs", state: "usable", tokens: 5 }],
      });
    routes[docRoute] = textAnswer("# Second version");
    routes[pollRoute] = () => json({ id: "j1", state: "updated" });

    expect(await screen.findByText("Documents updated.", undefined, { timeout: 4000 })).toBeTruthy();
    expect(await screen.findByRole("heading", { name: "Second version" })).toBeTruthy();
    await vi.waitFor(() => expect(names()).toEqual(["Architecture", "new"]));
    expect(refreshButton().hasAttribute("disabled")).toBe(false);
  }, 10_000);

  it.each([
    ["the resync could not be started", () => json({ state: "not_updated", reason: "not cloned" }, 202), "not cloned"],
    ["the request is refused", () => fail(500), "boom"],
  ])("says the documents were not updated when %s, and keeps the list", async (_, answer, reason) => {
    routes[startRoute] = answer;
    renderView();
    await screen.findByRole("list", { name: "Documents" });
    fireEvent.click(refreshButton());

    expect(await screen.findByText(`Documents were not updated: ${reason}`)).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
    expect(refreshButton().hasAttribute("disabled")).toBe(false);
  });

  it("offers Retry instead of the old list when the updated list cannot be loaded", async () => {
    routes[startRoute] = () => json({ id: "j1", state: "updated" }, 202);
    renderView();
    await screen.findByRole("list", { name: "Documents" });
    routes[listRoute] = () => fail(500);
    fireEvent.click(refreshButton());

    const retry = await screen.findByRole("button", { name: "Retry" });
    expect(screen.queryByRole("list", { name: "Documents" })).toBeNull();

    routes[listRoute] = () => json({ ...LIST, documents: [LIST.documents[0]!] });
    fireEvent.click(retry);
    await screen.findByRole("list", { name: "Documents" });
    expect(names()).toEqual(["Architecture"]);
  });

  it("shows the reason of a failed resync", async () => {
    routes[startRoute] = () => json({ id: "j1", state: "running" }, 202);
    routes[pollRoute] = () => json({ id: "j1", state: "not_updated", reason: "could not reach the remote" });
    renderView();
    await screen.findByRole("list", { name: "Documents" });
    fireEvent.click(refreshButton());

    expect(await screen.findByText("Documents were not updated: could not reach the remote")).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
  });

  it("is not confirmed when the start request gets no answer", async () => {
    routes[startRoute] = () => Promise.reject(new TypeError("offline"));
    renderView();
    await screen.findByRole("list", { name: "Documents" });
    fireEvent.click(refreshButton());

    expect(await screen.findByText(/The update is not confirmed/)).toBeTruthy();
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
  });

  it("stays running before 120 s and is not confirmed at 120 s, despite poll errors", async () => {
    vi.useFakeTimers();
    routes[startRoute] = () => json({ id: "j1", state: "running" }, 202);
    routes[pollRoute] = () => fail(500);
    renderView();
    const advance = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    await advance(10);
    fireEvent.click(refreshButton());

    await advance(119_000);
    expect(screen.getByRole("status").textContent).toBe("Updating the documents…");
    expect(refreshButton().hasAttribute("disabled")).toBe(true);

    await advance(1_000);
    expect(screen.getByRole("status").textContent).toContain("The update is not confirmed");
    expect(refreshButton().hasAttribute("disabled")).toBe(false);
    expect(screen.getAllByRole("listitem")).toHaveLength(3);

    const polls = () => fetchMock.mock.calls.filter(([u]) => u.endsWith("/resync/j1")).length;
    const atTimeout = polls();
    expect(atTimeout).toBeGreaterThan(1);
    await advance(10_000);
    expect(polls()).toBe(atTimeout);
  });
});
