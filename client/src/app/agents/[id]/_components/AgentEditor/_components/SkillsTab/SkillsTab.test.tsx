import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { AgentSkillLink, SkillListItem } from "@devdigest/shared";
import agentMessages from "../../../../../../../../messages/en/agents.json";
import skillMessages from "../../../../../../../../messages/en/skills.json";

const mutate = vi.fn();
const state = { links: [] as AgentSkillLink[], skills: [] as SkillListItem[], isPending: false };

vi.mock("../../../../../../../lib/hooks/skills", () => ({
  useSkills: () => ({ data: state.skills }),
  useAgentSkillLinks: () => ({ data: state.links }),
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
  state.isPending = false;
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
    expect(screen.getByText("skill-c").closest("li")).toHaveTextContent("disabled globally");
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

  it("unlinks a skill", () => {
    renderTab();
    fireEvent.click(button("Unlink skill-a"));
    expect(sent().skills.map((l: { skill_id: string }) => l.skill_id)).toEqual(["b", "c"]);
  });

  it("links an unlinked skill at the end, enabled", () => {
    renderTab();
    fireEvent.click(button("Link skill"));
    fireEvent.click(screen.getByText("skill-d"));
    expect(sent().skills.at(-1)).toEqual({ skill_id: "d", enabled: true });
    expect(sent().skills).toHaveLength(4);
  });

  it("disables every control while a save is in flight", () => {
    state.isPending = true;
    renderTab();
    for (const el of [...screen.getAllByRole("checkbox"), button("Unlink skill-a"), button("Move skill-a down")]) {
      expect(el).toBeDisabled();
    }
    expect(button("Link skill")).toBeDisabled();
  });

  it("shows an empty hint when nothing is linked", () => {
    state.links = [];
    renderTab();
    expect(screen.getByText("No skills linked yet.")).toBeInTheDocument();
  });
});
