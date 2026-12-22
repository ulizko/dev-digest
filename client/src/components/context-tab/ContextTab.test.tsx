import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within, waitFor } from "@testing-library/react";
import type { DocumentAttachments, ProjectDocument, ProjectDocumentList, UnusableReason } from "@devdigest/shared";
import { IntlProvider } from "@/test/intl";
import { Providers } from "@/lib/providers";

vi.mock("next/navigation", () => ({ usePathname: () => "/agents/ag1" }));

import { ContextTab } from "./ContextTab";

type Attachment = DocumentAttachments["attachments"][number];

const doc = (path: string, tokens: number): ProjectDocument => ({
  path,
  type: path.split("/")[0]!,
  state: "usable",
  tokens,
  agent_count: 0,
});
const HUGE: ProjectDocument = { path: "specs/huge.md", type: "specs", state: "too_large", agent_count: 0 };
const DOCS = [doc("docs/a.md", 100), doc("docs/b.md", 20), doc("insights/c.md", 3), HUGE];

const usable = (path: string, tokens: number): Attachment => ({ path, state: "usable", tokens });
const unusable = (path: string, reason: UnusableReason): Attachment => ({ path, state: "unusable", reason });

type Owner = "agent" | "skill";
const OWNER_ID: Record<Owner, string> = { agent: "ag1", skill: "s1" };

let list: ProjectDocumentList;
let stored: Record<Owner, Attachment[]>;
let puts: string[][];
let overrides: Partial<Record<"list" | "attachments" | "save", () => Promise<Response>>>;

const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } }));
const fail = (status: number) => json({ error: { code: "x", message: "save refused" } }, status);
const never = () => new Promise<Response>(() => {});

const answer = (owner: Owner, path: string): Attachment => {
  const found = list.documents.find((d) => d.path === path);
  return stored[owner].find((a) => a.path === path) ?? usable(path, found?.tokens ?? 0);
};
const SKILL = { skill_id: OWNER_ID.skill, skill_name: "api-rubric" };
const inherited = () =>
  stored.skill.filter((a) => !stored.agent.some((own) => own.path === a.path)).map((a) => ({ ...a, ...SKILL }));
const body = (owner: Owner) =>
  owner === "skill" ? { attachments: stored.skill } : { attachments: stored.agent, inherited: inherited() };

const fetchMock = vi.fn((url: string, init?: RequestInit) => {
  const { pathname, searchParams } = new URL(url);
  if (pathname === "/repos") return json([{ id: "r1", full_name: "acme/api" }]);
  if (pathname === "/repos/r1/context") return overrides.list?.() ?? json(list);
  if (pathname === "/repos/r1/context/document") {
    return json({ path: searchParams.get("path"), state: "usable", text: "# Layering rules", tokens: 5 });
  }
  const owner = (["agent", "skill"] as const).find((o) => pathname === `/${o}s/${OWNER_ID[o]}/documents`);
  if (owner && init?.method === "PUT") {
    const sent = JSON.parse(String(init.body)) as { repo_id: string; paths: string[] };
    puts.push(sent.paths);
    if (overrides.save) return overrides.save();
    stored[owner] = sent.paths.map((path) => answer(owner, path));
    return json(body(owner));
  }
  if (owner && searchParams.get("repo_id") === "r1") return overrides.attachments?.() ?? json(body(owner));
  throw new Error(`unexpected ${init?.method ?? "GET"} ${pathname}`);
});

const rows = () => screen.queryAllByRole("listitem");
const rowOf = (path: string) => screen.getByRole("checkbox", { name: `Attach ${path}` }).closest("li")!;
const checkbox = (path: string) => screen.getByRole("checkbox", { name: `Attach ${path}` });
const paths = () => screen.getAllByRole("checkbox").map((c) => c.getAttribute("aria-label")!.replace("Attach ", ""));
const button = (name: string) => screen.getByRole("button", { name });
const total = (text: string) => screen.findByText(`≈ ${text} tokens per prompt`);
const filter = (value: string) =>
  fireEvent.change(screen.getByRole("searchbox", { name: "Filter documents by path" }), { target: { value } });
const idle = () => waitFor(() => expect(screen.getAllByRole("checkbox")[0]).toBeEnabled());

const dataTransfer = { setData: vi.fn(), setDragImage: vi.fn(), effectAllowed: "", dropEffect: "" };
const grip = (path: string) => screen.getByTitle(`Drag ${path} to reorder`);
const dragOnto = (from: string, onto: string) => {
  fireEvent.dragStart(grip(from), { dataTransfer });
  fireEvent.dragOver(rowOf(onto), { dataTransfer });
  fireEvent.drop(rowOf(onto), { dataTransfer });
};

beforeEach(() => {
  list = { folders: ["docs", "specs"], cloned: true, documents: DOCS };
  stored = { agent: [], skill: [] };
  puts = [];
  overrides = {};
  fetchMock.mockClear();
  vi.stubGlobal("localStorage", { getItem: () => "r1", setItem: () => {} });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe.each([
  ["agent", "Project context", (n: number) => `${n} of 4 attached`],
  ["skill", "Project context to use", (n: number) => `${n} attached`],
] as const)("ContextTab of the %s", (owner, title, counter) => {
  beforeEach(() => {
    stored[owner] = [usable("insights/c.md", 3), usable("docs/b.md", 20)];
  });

  const renderTab = () =>
    render(
      <IntlProvider>
        <Providers>
          <ContextTab owner={owner} ownerId={OWNER_ID[owner]} />
        </Providers>
      </IntlProvider>,
    );
  const open = async () => {
    renderTab();
    await screen.findByRole("heading", { name: title });
  };

  it("lists attached documents in their order, then the others by path, with their details", async () => {
    list = { ...list, documents: [...DOCS].reverse() };
    await open();

    expect(paths()).toEqual(["insights/c.md", "docs/b.md", "docs/a.md", "specs/huge.md"]);
    expect(rowOf("docs/a.md")).toHaveTextContent("a.mddocsdocs≈ 100 tokens");
    expect(within(rowOf("docs/a.md")).getByRole("button", { name: "Preview docs/a.md" })).toBeInTheDocument();
    expect(rowOf("specs/huge.md")).toHaveTextContent("Too large (over 50,000 characters)");
    expect(within(rowOf("specs/huge.md")).queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByText(counter(2))).toBeInTheDocument();
    expect(checkbox("docs/b.md")).toHaveAttribute("aria-checked", "true");
    expect(checkbox("docs/a.md")).toHaveAttribute("aria-checked", "false");
    expect(screen.queryByRole("button", { name: "Move docs/a.md up" })).not.toBeInTheDocument();
  });

  it("saves every tick and untick at once, appending last, and recalculates the total", async () => {
    await open();
    expect(await total("23")).toBeInTheDocument();

    fireEvent.click(checkbox("docs/a.md"));
    expect(await total("123")).toBeInTheDocument();
    expect(puts.at(-1)).toEqual(["insights/c.md", "docs/b.md", "docs/a.md"]);

    await idle();
    fireEvent.click(checkbox("docs/b.md"));
    expect(await total("103")).toBeInTheDocument();
    expect(puts.at(-1)).toEqual(["insights/c.md", "docs/a.md"]);
  });

  it("saves the order changed by the arrows and by dragging", async () => {
    await open();
    expect(button("Move insights/c.md up")).toBeDisabled();
    expect(button("Move docs/b.md down")).toBeDisabled();

    fireEvent.click(button("Move docs/b.md up"));
    await waitFor(() => expect(paths().slice(0, 2)).toEqual(["docs/b.md", "insights/c.md"]));
    expect(puts.at(-1)).toEqual(["docs/b.md", "insights/c.md"]);

    await idle();
    dragOnto("insights/c.md", "docs/b.md");
    await waitFor(() => expect(puts.at(-1)).toEqual(["insights/c.md", "docs/b.md"]));
  });

  it("filters ignoring case, keeps counter and total, and blocks both ways of reordering", async () => {
    await open();
    filter("DOCS/");
    expect(paths()).toEqual(["docs/b.md", "docs/a.md"]);
    expect(screen.getByText(counter(2))).toBeInTheDocument();
    expect(await total("23")).toBeInTheDocument();
    expect(screen.getByText("Clear the filter to reorder.")).toBeInTheDocument();
    expect(button("Move docs/b.md up")).toBeDisabled();
    expect(grip("docs/b.md")).toHaveAttribute("draggable", "false");
    dragOnto("docs/b.md", "docs/b.md");
    expect(puts).toEqual([]);

    filter("nothing-like-this");
    expect(rows()).toHaveLength(0);
    expect(screen.getByText("No matching documents")).toBeInTheDocument();
  });

  it.each([
    [20_000, false],
    [20_001, true],
  ])("warns above 20,000 tokens without blocking saving: %i", async (tokens, warns) => {
    stored[owner] = [usable("docs/a.md", tokens)];
    await open();
    expect(screen.queryByText(/Over 20,000 tokens per prompt/) !== null).toBe(warns);
    fireEvent.click(checkbox("docs/b.md"));
    await waitFor(() => expect(puts).toHaveLength(1));
  });

  it.each<[UnusableReason, string]>([
    ["not_found", "Not found"],
    ["too_large", "Too large (over 50,000 characters)"],
    ["outside_folders", "Outside the search folders"],
    ["link_or_outside", "A link, or leads outside the repository"],
    ["not_cloned", "Repository is not cloned"],
  ])("shows why an attachment is unusable and lets the user detach it: %s", async (reason, text) => {
    stored[owner] = [usable("docs/b.md", 20), unusable("specs/gone.md", reason)];
    await open();

    expect(within(rowOf("specs/gone.md")).getByText(text)).toBeInTheDocument();
    expect(within(rowOf("specs/gone.md")).queryByRole("button", { name: /Preview/ })).not.toBeInTheDocument();
    expect(screen.getByText(counter(2))).toBeInTheDocument();
    expect(await total("20")).toBeInTheDocument();

    fireEvent.click(checkbox("specs/gone.md"));
    await waitFor(() => expect(screen.getByText(counter(1))).toBeInTheDocument());
    expect(puts.at(-1)).toEqual(["docs/b.md"]);
  });

  it("keeps a too large document disabled unless it is attached", async () => {
    await open();
    expect(checkbox("specs/huge.md")).toBeDisabled();
    cleanup();

    stored[owner] = [unusable("specs/huge.md", "too_large")];
    await open();
    expect(checkbox("specs/huge.md")).toBeEnabled();
    fireEvent.click(checkbox("specs/huge.md"));
    await waitFor(() => expect(checkbox("specs/huge.md")).toBeDisabled());
  });

  it("stops at 20 attachments and states the limit", async () => {
    const many = Array.from({ length: 21 }, (_, i) => doc(`docs/${String(i).padStart(2, "0")}.md`, 1));
    list = { ...list, documents: many };
    stored[owner] = many.slice(0, 20).map((d) => usable(d.path, 1));
    await open();

    expect(screen.getByText("Limit reached: at most 20 documents can be attached.")).toBeInTheDocument();
    expect(checkbox("docs/20.md")).toBeDisabled();
    expect(checkbox("docs/00.md")).toBeEnabled();
  });

  it("keeps every control unavailable while a save is in progress", async () => {
    await open();
    overrides.save = never;
    fireEvent.click(checkbox("docs/a.md"));

    await waitFor(() => expect(checkbox("docs/a.md")).toBeDisabled());
    for (const el of screen.getAllByRole("checkbox")) expect(el).toBeDisabled();
    expect(button("Move docs/b.md up")).toBeDisabled();
    expect(button("Move insights/c.md down")).toBeDisabled();
    expect(grip("docs/b.md")).toHaveAttribute("draggable", "false");
    expect(checkbox("docs/a.md")).toHaveAttribute("aria-checked", "false");
  });

  it.each(["list", "attachments"] as const)("offers no controls while the %s are loading", async (query) => {
    overrides[query] = never;
    renderTab();
    await waitFor(() => expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(3));
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: title })).not.toBeInTheDocument();
  });

  it.each(["list", "attachments"] as const)("offers Retry, not controls, when the %s fail to load", async (query) => {
    overrides[query] = () => fail(404);
    renderTab();
    const retry = await screen.findByRole("button", { name: "Retry" }, { timeout: 4000 });
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();

    overrides = {};
    fireEvent.click(retry);
    expect(await screen.findByRole("checkbox", { name: "Attach docs/a.md" })).toBeInTheDocument();
  });

  it("shows the stored attachments and a notification after a failed save", async () => {
    await open();
    overrides.save = () => fail(422);
    fireEvent.click(checkbox("docs/a.md"));

    expect(await screen.findByText("save refused")).toBeInTheDocument();
    await idle();
    expect(checkbox("docs/a.md")).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText(counter(2))).toBeInTheDocument();
  });

  it("offers Retry instead of old data when the reload after a failed save fails", async () => {
    await open();
    overrides.save = () => fail(422);
    overrides.attachments = () => fail(404);
    fireEvent.click(checkbox("docs/a.md"));

    expect(await screen.findByRole("button", { name: "Retry" }, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("previews a document as rendered Markdown", async () => {
    await open();
    fireEvent.click(button("Preview docs/a.md"));
    const dialog = screen.getByRole("dialog", { name: "docs/a.md" });
    expect(await within(dialog).findByRole("heading", { name: "Layering rules" })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it.each([
    [{ cloned: false }, "Repository is not cloned"],
    [{ cloned: true }, "No documents found"],
  ])("shows the repository state above the attached rows: %o", async (patch, title) => {
    list = { ...list, ...patch, documents: [] };
    stored[owner] = [unusable("docs/a.md", "not_found")];
    await open();
    expect(screen.getAllByText(title).length).toBeGreaterThan(0);
    expect(paths()).toEqual(["docs/a.md"]);
    expect(checkbox("docs/a.md")).toBeEnabled();
  });
});

describe("ContextTab of an agent with inherited documents", () => {
  const tree = (...owners: Owner[]) => (
    <IntlProvider>
      <Providers>
        {owners.map((owner) => (
          <div key={owner} data-testid={owner}>
            <ContextTab owner={owner} ownerId={OWNER_ID[owner]} />
          </div>
        ))}
      </Providers>
    </IntlProvider>
  );
  const open = async () => {
    render(tree("agent"));
    await screen.findByRole("heading", { name: "Project context" });
  };
  const section = () => screen.queryByRole("list", { name: "Inherited documents" });
  const inheritedRows = () => within(section()!).getAllByRole("listitem");
  const skillLink = (path: string) =>
    screen.getByRole("link", { name: `Open skill api-rubric to manage ${path}` });
  const agentTab = () => within(screen.getByTestId("agent"));

  beforeEach(() => {
    stored = { agent: [usable("docs/b.md", 20)], skill: [usable("docs/a.md", 100)] };
  });

  it("moves a document between the section and the own rows, counting it once", async () => {
    await open();
    expect(inheritedRows()).toHaveLength(1);
    expect(inheritedRows()[0]).toHaveTextContent("a.mddocsapi-rubric≈ 100 tokens");
    expect(skillLink("docs/a.md")).toHaveAttribute("href", "/skills/s1?tab=context");
    expect(within(section()!).queryByRole("checkbox")).not.toBeInTheDocument();
    expect(within(section()!).queryByRole("button")).not.toBeInTheDocument();
    expect(checkbox("docs/a.md")).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText("1 of 4 attached")).toBeInTheDocument();
    expect(await total("120")).toBeInTheDocument();

    fireEvent.click(checkbox("docs/a.md"));
    await waitFor(() => expect(section()).not.toBeInTheDocument());
    expect(screen.getByText("2 of 4 attached")).toBeInTheDocument();
    expect(await total("120")).toBeInTheDocument();

    await idle();
    fireEvent.click(checkbox("docs/a.md"));
    await waitFor(() => expect(inheritedRows()).toHaveLength(1));
    expect(screen.getByText("1 of 4 attached")).toBeInTheDocument();
    expect(await total("120")).toBeInTheDocument();

    await idle();
    fireEvent.click(checkbox("insights/c.md"));
    expect(await total("123")).toBeInTheDocument();
    await idle();
    fireEvent.click(checkbox("insights/c.md"));
    expect(await total("120")).toBeInTheDocument();
  });

  it.each([
    [1, false],
    [2, true],
  ])("warns when own and inherited together pass 20,000 tokens: 19,999 + %i", async (own, warns) => {
    stored = { agent: [usable("docs/b.md", own)], skill: [usable("docs/a.md", 19_999)] };
    await open();
    expect(screen.queryByText(/Over 20,000 tokens per prompt/) !== null).toBe(warns);
  });

  it("shows why an inherited document is unusable and leads to its skill", async () => {
    stored.skill = [unusable("specs/gone.md", "not_found")];
    await open();

    expect(inheritedRows()[0]).toHaveTextContent("gone.mdspecsapi-rubricNot found");
    expect(skillLink("specs/gone.md")).toHaveAttribute("href", "/skills/s1?tab=context");
    expect(within(section()!).queryByRole("checkbox")).not.toBeInTheDocument();
    expect(within(section()!).queryByRole("button")).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: "Attach specs/gone.md" })).not.toBeInTheDocument();
    expect(await total("20")).toBeInTheDocument();
    filter("gone");
    expect(inheritedRows()).toHaveLength(1);
    expect(screen.queryByText("No matching documents")).not.toBeInTheDocument();
  });

  it("filters the inherited rows and leaves the total", async () => {
    await open();
    filter("DOCS/A");
    expect(inheritedRows()).toHaveLength(1);
    filter("nothing");
    expect(screen.getByText("No matching documents")).toBeInTheDocument();
    filter("docs/b");
    expect(section()).not.toBeInTheDocument();
    expect(await total("120")).toBeInTheDocument();
  });

  it.each([true, false])("shows inherited rows without documents in the list, cloned: %s", async (cloned) => {
    list = { ...list, cloned, documents: [] };
    stored = { agent: [], skill: [unusable("docs/a.md", cloned ? "not_found" : "not_cloned")] };
    await open();
    expect(inheritedRows()).toHaveLength(1);
  });

  it("has no inherited section in the skill's tab", async () => {
    render(tree("skill"));
    await screen.findByRole("heading", { name: "Project context to use" });
    expect(section()).not.toBeInTheDocument();
  });

  it("updates a mounted agent tab after a save in the skill's tab", async () => {
    render(tree("agent", "skill"));
    await screen.findByRole("heading", { name: "Project context to use" });
    await screen.findByRole("heading", { name: "Project context" });
    expect(await agentTab().findByText("≈ 120 tokens per prompt")).toBeInTheDocument();

    fireEvent.click(within(screen.getByTestId("skill")).getByRole("checkbox", { name: "Attach insights/c.md" }));
    expect(await agentTab().findByText("≈ 123 tokens per prompt")).toBeInTheDocument();
    expect(within(agentTab().getByRole("list", { name: "Inherited documents" })).getAllByRole("listitem")).toHaveLength(2);
  });

  it("restarts the first load of an agent tab opened while a skill save is pending", async () => {
    let commit!: () => void;
    overrides.save = () =>
      new Promise<void>((resolve) => (commit = resolve)).then(() => {
        stored.skill = [usable("insights/c.md", 3)];
        overrides.attachments = undefined;
        return json(body("skill"));
      });
    const view = render(tree("skill"));
    await screen.findByRole("heading", { name: "Project context to use" });
    fireEvent.click(checkbox("insights/c.md"));
    await waitFor(() => expect(commit).toBeDefined());

    const before = body("agent");
    let answerLate!: () => void;
    overrides.attachments = () => new Promise<void>((resolve) => (answerLate = resolve)).then(() => json(before));
    view.rerender(tree("agent"));
    await waitFor(() => expect(answerLate).toBeDefined());

    commit();
    await waitFor(() => expect(overrides.attachments).toBeUndefined());
    answerLate();
    expect(await total("23")).toBeInTheDocument();
    expect(skillLink("insights/c.md")).toBeInTheDocument();
  });

  it("keeps a remounted tab disabled until the refetch brings the new section", async () => {
    const view = render(tree("agent"));
    await screen.findByRole("heading", { name: "Project context" });
    view.rerender(tree());

    stored.skill = [usable("insights/c.md", 3)];
    let release!: () => void;
    overrides.attachments = () =>
      new Promise<void>((resolve) => (release = resolve)).then(() => json(body("agent")));
    view.rerender(tree("agent"));

    for (const el of screen.getAllByRole("checkbox")) expect(el).toBeDisabled();
    await waitFor(() => expect(release).toBeDefined());
    release();
    expect(await total("23")).toBeInTheDocument();
    expect(skillLink("insights/c.md")).toBeInTheDocument();
    await idle();
  });
});
