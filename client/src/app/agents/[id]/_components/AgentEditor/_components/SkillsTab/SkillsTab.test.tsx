import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { AgentSkillLink, SkillListItem } from "@devdigest/shared";
import agentMessages from "../../../../../../../../messages/en/agents.json";
import skillMessages from "../../../../../../../../messages/en/skills.json";

const mutate = vi.fn();
const refetchLinks = vi.fn();
const state = {
  links: [] as AgentSkillLink[] | undefined,
  skills: [] as SkillListItem[] | undefined,
  linksError: false,
  isPending: false,
};

vi.mock("../../../../../../../lib/hooks/skills", () => ({
  useSkills: () => ({ data: state.skills, isLoading: state.skills === undefined, isError: false, refetch: vi.fn() }),
  useAgentSkillLinks: () => ({
    data: state.links,
    isLoading: state.links === undefined && !state.linksError,
    isError: state.linksError,
    refetch: refetchLinks,
  }),
  useSetAgentSkills: () => ({ mutate, isPending: state.isPending }),
}));

import { SkillsTab } from "./SkillsTab";

const skill = (id: string, enabled = true): SkillListItem => ({
  id,
  name: `skill-${id}`,
  description: "Use when X.",
  type: "rubric",
  source: "manual",
  body: "b",
  enabled,
  version: 1,
  evidence_files: null,
  agent_count: 1,
});
const link = (skill_id: string, order: number, enabled = true): AgentSkillLink => ({
  agent_id: "ag1",
  skill_id,
  order,
  enabled,
});

function renderTab() {
  render(
    <NextIntlClientProvider locale="en" messages={{ agents: agentMessages, skills: skillMessages }}>
      <SkillsTab agentId="ag1" />
    </NextIntlClientProvider>,
  );
}

const sent = () => mutate.mock.calls.at(-1)![0];
const button = (name: string) => screen.getByRole("button", { name });

beforeEach(() => {
  mutate.mockReset();
  refetchLinks.mockReset();
  state.isPending = false;
  state.linksError = false;
  state.skills = [skill("a"), skill("b"), skill("c", false), skill("d")];
  state.links = [link("a", 0), link("b", 1, false), link("c", 2)];
});
afterEach(cleanup);

describe("SkillsTab", () => {
  it("counts only skills enabled for the agent and globally", () => {
    renderTab();
    expect(screen.getByText("1 of 3 enabled")).toBeInTheDocument();
  });

  it("marks a globally disabled skill", () => {
    renderTab();
    expect(screen.getByText("skill-c").closest("li")).toHaveTextContent(
      "disabled globally — won't run until enabled on the Skills page",
    );
  });

  it("unchecking sends the whole set in the same order", () => {
    renderTab();
    fireEvent.click(screen.getByRole("checkbox", { name: "Enable skill-a for this agent" }));
    expect(sent()).toEqual({
      agentId: "ag1",
      skills: [
        { skill_id: "a", enabled: false },
        { skill_id: "b", enabled: false },
        { skill_id: "c", enabled: true },
      ],
    });
  });

  it("moves a skill up", () => {
    renderTab();
    fireEvent.click(button("Move skill-b up"));
    expect(sent().skills.map((l: { skill_id: string }) => l.skill_id)).toEqual(["b", "a", "c"]);
  });

  it("disables the outer arrows", () => {
    renderTab();
    expect(button("Move skill-a up")).toBeDisabled();
    expect(button("Move skill-c down")).toBeDisabled();
    expect(button("Move skill-a down")).toBeEnabled();
  });

  describe("drag and drop", () => {
    const dataTransfer = { setData: vi.fn(), setDragImage: vi.fn(), effectAllowed: "", dropEffect: "" };
    const grip = (name: string) => screen.getByTitle(`Drag ${name} to reorder`);
    const row = (name: string) => screen.getByText(name).closest("li")!;
    const dragOnto = (from: string, onto: string) => {
      fireEvent.dragStart(grip(from), { dataTransfer });
      fireEvent.dragOver(row(onto), { dataTransfer });
      fireEvent.drop(row(onto), { dataTransfer });
    };
    const order = () => sent().skills.map((l: { skill_id: string }) => l.skill_id);

    it("drops a skill onto another row's place", () => {
      renderTab();
      dragOnto("skill-a", "skill-c");
      expect(order()).toEqual(["b", "c", "a"]);
    });

    it("drops upwards onto the first row", () => {
      renderTab();
      dragOnto("skill-c", "skill-a");
      expect(order()).toEqual(["c", "a", "b"]);
    });

    it("sends nothing when dropped onto itself", () => {
      renderTab();
      dragOnto("skill-b", "skill-b");
      expect(mutate).not.toHaveBeenCalled();
    });

    it("ignores a drop that did not start on a grip", () => {
      renderTab();
      fireEvent.dragOver(row("skill-a"), { dataTransfer });
      fireEvent.drop(row("skill-a"), { dataTransfer });
      expect(mutate).not.toHaveBeenCalled();
    });

    it("does not offer the grip while a save is in flight", () => {
      state.isPending = true;
      renderTab();
      expect(grip("skill-a")).toHaveAttribute("draggable", "false");
    });
  });

  it("unlinks a skill", () => {
    renderTab();
    fireEvent.click(button("Unlink skill-a"));
    expect(sent().skills.map((l: { skill_id: string }) => l.skill_id)).toEqual(["b", "c"]);
  });

  it("links several skills at once, at the end, in the order picked", () => {
    state.skills = [...state.skills!, skill("e")];
    renderTab();
    fireEvent.click(button("Link skill"));
    expect(button("Link 0 skills")).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: "skill-e" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "skill-d" }));
    fireEvent.click(button("Link 2 skills"));
    expect(mutate).toHaveBeenCalledTimes(1);
    expect(sent().skills.slice(3)).toEqual([
      { skill_id: "e", enabled: true },
      { skill_id: "d", enabled: true },
    ]);
    expect(screen.queryByRole("checkbox", { name: "skill-e" })).not.toBeInTheDocument();
  });

  it("announces the Link skill panel and closes it on Escape", () => {
    renderTab();
    const trigger = button("Link skill");
    expect(trigger).toHaveAttribute("aria-haspopup", "dialog");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(trigger);
    expect(trigger).toHaveAttribute("aria-expanded", "true");
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("checkbox", { name: "skill-d" })).not.toBeInTheDocument();
    expect(trigger).toHaveAttribute("aria-expanded", "false");
  });

  it("names the panel, returns focus on Escape and forgets an unsent pick", () => {
    renderTab();
    const trigger = button("Link skill");
    fireEvent.click(trigger);
    expect(screen.getByRole("dialog", { name: "Link skill" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("checkbox", { name: "skill-d" }));
    fireEvent.keyDown(document, { key: "Escape" });
    expect(trigger).toHaveFocus();
    fireEvent.click(trigger);
    expect(screen.getByRole("checkbox", { name: "skill-d" })).toHaveAttribute("aria-checked", "false");
  });

  it("closes the panel on a click outside", () => {
    renderTab();
    fireEvent.click(button("Link skill"));
    fireEvent.mouseDown(document.body);
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("unpicking a skill leaves it out", () => {
    renderTab();
    fireEvent.click(button("Link skill"));
    const d = screen.getByRole("checkbox", { name: "skill-d" });
    fireEvent.click(d);
    fireEvent.click(d);
    expect(button("Link 0 skills")).toBeDisabled();
  });

  it("says when every skill is already linked", () => {
    state.skills = state.skills!.filter((sk) => sk.id !== "d");
    renderTab();
    fireEvent.click(button("Link skill"));
    expect(screen.getByText("All skills are linked")).toBeInTheDocument();
  });

  it("disables every control while a save is in flight", () => {
    state.isPending = true;
    renderTab();
    for (const el of [...screen.getAllByRole("checkbox"), button("Unlink skill-a"), button("Move skill-a down")]) {
      expect(el).toBeDisabled();
    }
    expect(button("Link skill")).toBeDisabled();
  });

  it("offers no edits while the links are still loading", () => {
    state.links = undefined;
    renderTab();
    expect(screen.queryByRole("button", { name: "Link skill" })).not.toBeInTheDocument();
    expect(screen.queryByText("No skills linked yet.")).not.toBeInTheDocument();
  });

  it("offers no edits while the skills are still loading", () => {
    state.skills = undefined;
    renderTab();
    expect(screen.queryByRole("button", { name: "Link skill" })).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("shows an error with retry instead of edits when the links fail to load", () => {
    state.links = undefined;
    state.linksError = true;
    renderTab();
    expect(screen.queryByRole("button", { name: "Link skill" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(refetchLinks).toHaveBeenCalled();
  });

  it("shows an empty hint when nothing is linked", () => {
    state.links = [];
    renderTab();
    expect(screen.getByText("No skills linked yet.")).toBeInTheDocument();
  });
});
