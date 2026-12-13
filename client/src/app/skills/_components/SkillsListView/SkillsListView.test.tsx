import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, act } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { SkillListItem } from "@devdigest/shared";
import messages from "../../../../../messages/en/skills.json";

const skillsQuery = { data: undefined as SkillListItem[] | undefined, isLoading: false, isError: false, refetch: vi.fn() };
const mutate = vi.fn();
const createMutate = vi.fn();
const previewMutate = vi.fn();
const importMutate = vi.fn();
const notifyError = vi.fn();

vi.mock("../../../../lib/hooks/skills", () => ({
  useSkills: () => skillsQuery,
  useUpdateSkill: () => ({ mutate, isPending: false }),
  useCreateSkill: () => ({ mutate: createMutate, isPending: false }),
  usePreviewSkillImport: () => ({ mutate: previewMutate, isPending: false }),
  useImportSkill: () => ({ mutate: importMutate, isPending: false }),
}));
const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));
vi.mock("../../../../lib/toast", () => ({ notify: { success: vi.fn(), error: (m: string) => notifyError(m) } }));
const readFailure = { fail: false };
vi.mock("./helpers", async (importActual) => {
  const actual = await importActual<typeof import("./helpers")>();
  return {
    ...actual,
    readAsBase64: (file: File) => (readFailure.fail ? Promise.reject(new Error("read failed")) : actual.readAsBase64(file)),
  };
});
vi.mock("../../../../components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import { SkillsListView } from "./SkillsListView";

const skill = (id: string, name: string, body: string): SkillListItem => ({
  id,
  name,
  description: `Use when ${name}.`,
  type: "rubric",
  source: "manual",
  body,
  enabled: true,
  version: 1,
  evidence_files: null,
  agent_count: 0,
});

function renderView() {
  render(
    <NextIntlClientProvider locale="en" messages={{ skills: messages }}>
      <SkillsListView />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  Object.assign(skillsQuery, { data: undefined, isLoading: false, isError: false, refetch: vi.fn() });
  mutate.mockReset();
  createMutate.mockReset();
  push.mockReset();
  previewMutate.mockReset();
  importMutate.mockReset();
  notifyError.mockReset();
});

const field = (name: string) => screen.getByRole("textbox", { name });
const type = (name: string, value: string) => fireEvent.change(field(name), { target: { value } });
const button = (name: string) => screen.getByRole("button", { name });

const openAddMenu = () => fireEvent.click(screen.getAllByRole("button", { name: "Add Skill" })[0]!);
const clickAddSkill = () => {
  openAddMenu();
  fireEvent.click(screen.getByText("Create skill"));
};

const PREVIEW = {
  name: "uncovered-branches",
  description: "Use when a PR adds branches.",
  type: "custom" as const,
  body: "Flag untested else paths.",
  ignored: ["uncovered-branches/scripts/run.sh"],
};

function pickFile(file: File) {
  openAddMenu();
  fireEvent.click(screen.getByText("Import from file"));
  fireEvent.change(screen.getByTestId("skill-file-input"), { target: { files: [file] } });
}

async function importPreview() {
  skillsQuery.data = [];
  renderView();
  previewMutate.mockImplementation((_f, opts) => opts.onSuccess(PREVIEW));
  pickFile(new File(["---\nname: x\n---\nbody"], "skill.zip"));
  return screen.findByRole("textbox", { name: "Name" });
}

function fillNewSkill() {
  clickAddSkill();
  type("Name", "  edge-cases ");
  type("Description", "Use when a diff adds a branch.");
  type("Skill body (Markdown)", "Check the empty list case.");
}

afterEach(cleanup);

describe("SkillsListView", () => {
  it("shows a skeleton while loading", () => {
    skillsQuery.isLoading = true;
    renderView();
    expect(screen.getByTestId("skills-skeleton")).toBeInTheDocument();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
  });

  it("shows an error with a working retry", () => {
    skillsQuery.isError = true;
    renderView();
    expect(screen.getByText("Could not load skills.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(skillsQuery.refetch).toHaveBeenCalled();
  });

  it("shows the empty state without an import call to action", () => {
    skillsQuery.data = [];
    renderView();
    expect(screen.getByText("No skills yet")).toBeInTheDocument();
    expect(screen.queryByText(/import/i)).not.toBeInTheDocument();
  });

  it("renders a card per skill and toggles through the mutation", () => {
    skillsQuery.data = [skill("a", "edge-cases", "# Edge"), skill("b", "flaky-tests", "# Flaky")];
    renderView();
    const switches = screen.getAllByRole("switch");
    expect(switches).toHaveLength(2);
    fireEvent.click(switches[0]!);
    expect(mutate).toHaveBeenCalledWith({ id: "a", patch: { enabled: false } });
  });

  it("opens the skill's page from its card", () => {
    skillsQuery.data = [skill("a", "edge-cases", "Check the empty list case.")];
    renderView();
    fireEvent.click(screen.getByText("edge-cases"));
    expect(push).toHaveBeenCalledWith("/skills/a");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("names the create drawer and closes it on Escape", () => {
    skillsQuery.data = [];
    renderView();
    clickAddSkill();
    expect(screen.getByRole("dialog", { name: "New skill" })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("creates a skill from Add Skill and opens its page", () => {
    skillsQuery.data = [];
    renderView();
    fillNewSkill();
    createMutate.mockImplementation((draft, opts) => {
      const created = { ...skill("n", draft.name, draft.body), description: draft.description, type: draft.type };
      skillsQuery.data = [created];
      opts.onSuccess(created);
    });
    fireEvent.click(button("Save skill"));
    expect(createMutate).toHaveBeenCalledWith(
      { name: "edge-cases", description: "Use when a diff adds a branch.", type: "custom", body: "Check the empty list case." },
      expect.anything(),
    );
    expect(push).toHaveBeenCalledWith("/skills/n");
  });

  it("keeps Save disabled until every field is filled", () => {
    skillsQuery.data = [];
    renderView();
    clickAddSkill();
    type("Name", "edge-cases");
    type("Description", "Use when a diff adds a branch.");
    expect(button("Save skill")).toBeDisabled();
    type("Skill body (Markdown)", "   ");
    expect(button("Save skill")).toBeDisabled();
    type("Skill body (Markdown)", "Body");
    expect(button("Save skill")).toBeEnabled();
  });

  it("keeps the form and typed values when create fails", () => {
    skillsQuery.data = [];
    renderView();
    fillNewSkill();
    createMutate.mockImplementation((_d, opts) => opts.onError?.(new Error("boom")));
    fireEvent.click(button("Save skill"));
    expect(field("Name")).toHaveValue("  edge-cases ");
  });

  it("previews an imported file with an honest notice and the skipped files", async () => {
    const name = await importPreview();
    expect(previewMutate).toHaveBeenCalledWith(
      { filename: "skill.zip", content_base64: btoa("---\nname: x\n---\nbody") },
      expect.anything(),
    );
    expect(name).toHaveValue("uncovered-branches");
    expect(screen.getByText(/saved disabled/)).toBeInTheDocument();
    expect(screen.getByText("uncovered-branches/scripts/run.sh")).toBeInTheDocument();
    expect(screen.queryByText(/untrusted data/i)).not.toBeInTheDocument();
  });

  it("imports the reviewed draft and opens its page", async () => {
    await importPreview();
    type("Description", "Use when a PR adds branches without tests.");
    importMutate.mockImplementation((draft, opts) => {
      const saved = { ...skill("n", draft.name, draft.body), source: "imported_file" as const, enabled: false };
      skillsQuery.data = [saved];
      opts.onSuccess(saved);
    });
    fireEvent.click(button("Import skill"));
    expect(importMutate).toHaveBeenCalledWith(
      {
        name: "uncovered-branches",
        description: "Use when a PR adds branches without tests.",
        type: "custom",
        body: "Flag untested else paths.",
      },
      expect.anything(),
    );
    expect(push).toHaveBeenCalledWith("/skills/n");
  });

  it("fills the import form from a preview that lands after another drawer opened", async () => {
    skillsQuery.data = [];
    renderView();
    let land: ((p: typeof PREVIEW) => void) | undefined;
    previewMutate.mockImplementation((_f, opts) => {
      land = opts.onSuccess;
    });
    pickFile(new File(["x"], "skill.zip"));
    await vi.waitFor(() => expect(land).toBeDefined());
    const addButtons = screen.getAllByRole("button", { name: "Add Skill" });
    fireEvent.click(addButtons[addButtons.length - 1]!);
    act(() => land!(PREVIEW));
    expect(await screen.findByRole("textbox", { name: "Name" })).toHaveValue("uncovered-branches");
  });

  it("cancel discards the import", async () => {
    await importPreview();
    fireEvent.click(button("Cancel"));
    expect(importMutate).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("tells the user when the file cannot be read", async () => {
    readFailure.fail = true;
    try {
      skillsQuery.data = [];
      renderView();
      pickFile(new File(["x"], "broken.md"));
      await vi.waitFor(() => expect(notifyError).toHaveBeenCalledWith("Could not read broken.md."));
      expect(previewMutate).not.toHaveBeenCalled();
    } finally {
      readFailure.fail = false;
    }
  });

  it("does not upload a file over 512 KB", () => {
    skillsQuery.data = [];
    renderView();
    pickFile(new File([new Uint8Array(600_000)], "big.md"));
    expect(previewMutate).not.toHaveBeenCalled();
    expect(notifyError).toHaveBeenCalledWith("big.md is larger than 512 KB.");
  });

  it("offers Add Skill in the empty state", () => {
    skillsQuery.data = [];
    renderView();
    const addButtons = screen.getAllByRole("button", { name: "Add Skill" });
    fireEvent.click(addButtons[addButtons.length - 1]!);
    expect(screen.getByText("New skill")).toBeInTheDocument();
  });
});
