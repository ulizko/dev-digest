import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within, act } from "@testing-library/react";
import type { Skill, SkillVersion } from "@devdigest/shared";
import { IntlProvider } from "@/test/intl";
import { ConfirmProvider } from "@/lib/confirm";

const nav = vi.hoisted(() => ({ tab: null as string | null, replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ id: "a" }),
  useSearchParams: () => new URLSearchParams(nav.tab ? { tab: nav.tab } : {}),
  useRouter: () => ({ replace: nav.replace, push: nav.push }),
  usePathname: () => "/skills/a",
}));

const SKILL: Skill = {
  id: "a",
  name: "edge-cases",
  description: "Use when a diff adds a branch.",
  type: "rubric",
  source: "manual",
  body: "Check empty input.\nCheck the limit.",
  enabled: true,
  version: 3,
  evidence_files: null,
};
const VERSIONS: SkillVersion[] = [
  { skill_id: "a", version: 3, body: SKILL.body, created_at: "2026-12-10T10:00:00.000Z" },
  { skill_id: "a", version: 2, body: SKILL.body, created_at: "2026-12-09T10:00:00.000Z" },
  { skill_id: "a", version: 1, body: "Check empty input.", created_at: "2026-12-08T10:00:00.000Z" },
];

const updateMutate = vi.fn();
const removeMutate = vi.fn();
const restoreMutate = vi.fn();
vi.mock("@/lib/hooks/skills", () => ({
  useSkill: () => ({ data: SKILL, isError: false, refetch: vi.fn() }),
  useSkillVersions: () => ({ data: VERSIONS, isError: false, refetch: vi.fn() }),
  useUpdateSkill: () => ({ mutate: updateMutate, isPending: false }),
  useDeleteSkill: () => ({ mutate: removeMutate, isPending: false }),
  useRestoreSkillVersion: () => ({ mutate: restoreMutate, isPending: false }),
}));
vi.mock("@/lib/toast", () => ({ notify: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import { SkillEditorView } from "./SkillEditorView";

function renderPage(tab: string | null = null) {
  nav.tab = tab;
  render(
    <IntlProvider>
      <ConfirmProvider>
        <SkillEditorView />
      </ConfirmProvider>
    </IntlProvider>,
  );
}

const button = (name: string) => screen.getByRole("button", { name });
const body = () => screen.getByRole("textbox", { name: "Skill body (Markdown)" });

beforeEach(() => {
  for (const fn of [nav.replace, nav.push, updateMutate, removeMutate, restoreMutate]) fn.mockReset();
});
afterEach(cleanup);

describe("SkillEditorView", () => {
  it("falls back to Config for an unknown tab and switches tabs through the URL", () => {
    renderPage("nope");
    expect(body()).toHaveValue(SKILL.body);
    fireEvent.click(screen.getByRole("button", { name: /Versioning/ }));
    expect(nav.replace).toHaveBeenCalledWith("/skills/a?tab=versioning");
  });

  describe("Config", () => {
    it("saves only the changed body and shows the server's answer", () => {
      renderPage();
      expect(button("Save skill")).toBeDisabled();
      fireEvent.change(body(), { target: { value: "New body" } });
      fireEvent.click(button("Save skill"));
      const [input, opts] = updateMutate.mock.calls[0]!;
      expect(input).toEqual({ id: "a", patch: { body: "New body" } });
      fireEvent.change(body(), { target: { value: "typed after save" } });
      act(() => opts.onSuccess({ ...SKILL, body: "Server body", version: 4 }));
      expect(body()).toHaveValue("Server body");
    });

    it("Cancel puts back the saved values", () => {
      renderPage();
      fireEvent.change(body(), { target: { value: "draft" } });
      fireEvent.click(button("Cancel"));
      expect(body()).toHaveValue(SKILL.body);
      expect(updateMutate).not.toHaveBeenCalled();
    });

    it("deletes after confirming and goes back to the list", async () => {
      renderPage();
      fireEvent.click(button("Delete"));
      const dialog = await screen.findByRole("alertdialog", { name: 'Delete skill "edge-cases"?' });
      fireEvent.click(within(dialog).getByRole("button", { name: "Delete skill" }));
      await vi.waitFor(() => expect(removeMutate).toHaveBeenCalledWith("a", expect.anything()));
      removeMutate.mock.calls[0]![1].onSuccess();
      expect(nav.push).toHaveBeenCalledWith("/skills");
    });
  });

  it("?tab=context shows the Context tab instead of the Config form", () => {
    renderPage("context");
    expect(screen.getByText("Select a repository in the sidebar to attach its documents.")).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Skill body (Markdown)" })).not.toBeInTheDocument();
  });

  it("Preview shows the block as injected and its token estimate", () => {
    renderPage("preview");
    const block = `### edge-cases\n${SKILL.body}`;
    expect(screen.getByText((_, el) => el?.tagName === "PRE" && el.textContent === block)).toBeInTheDocument();
    expect(screen.getByText(`≈ ${Math.ceil(block.length / 4)} tokens`)).toBeInTheDocument();
  });

  describe("Versioning", () => {
    it("diffs the current body against a picked version and restores it after confirming", async () => {
      renderPage("versioning");
      expect(screen.queryByRole("button", { name: /Restore/ })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: /^v1/ }));
      expect(screen.getByText("What restoring v1 changes")).toBeInTheDocument();
      expect(screen.getByText("- Check the limit.")).toBeInTheDocument();
      fireEvent.click(button("Restore v1"));
      const dialog = await screen.findByRole("alertdialog", { name: "Restore v1?" });
      fireEvent.click(within(dialog).getByRole("button", { name: "Restore" }));
      await vi.waitFor(() => expect(restoreMutate).toHaveBeenCalledWith({ id: "a", version: 1 }, expect.anything()));
    });

    it("offers no restore for the current version or one with the same body", () => {
      renderPage("versioning");
      fireEvent.click(screen.getByRole("button", { name: /^v3/ }));
      expect(screen.getByText(/Pick an older version/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: /^v2/ }));
      expect(screen.getByText(/Same as current/)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Restore v2" })).not.toBeInTheDocument();
    });
  });
});
