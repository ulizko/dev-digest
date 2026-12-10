import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { SkillListItem } from "@devdigest/shared";
import messages from "../../../../../../../messages/en/skills.json";
import { SkillCard } from "./SkillCard";

afterEach(cleanup);

const SKILL: SkillListItem = {
  id: "sk1",
  name: "uncovered-branches",
  description: "Use when a PR adds branches without tests.",
  type: "rubric",
  source: "manual",
  body: "# Rule",
  enabled: true,
  version: 1,
  evidence_files: null,
  agent_count: 2,
};

function renderCard(skill: SkillListItem, onOpen = vi.fn(), onToggle = vi.fn()) {
  render(
    <NextIntlClientProvider locale="en" messages={{ skills: messages }}>
      <SkillCard skill={skill} onOpen={onOpen} onToggle={onToggle} />
    </NextIntlClientProvider>,
  );
  return { onOpen, onToggle };
}

describe("SkillCard — needs vetting", () => {
  it("flags an imported skill that is still disabled", () => {
    renderCard({ ...SKILL, source: "imported_file", enabled: false });
    expect(screen.getByText("needs vetting")).toHaveAttribute("title", "Untrusted source — vet before enabling");
  });

  it("drops the flag once the imported skill is enabled", () => {
    renderCard({ ...SKILL, source: "imported_file", enabled: true });
    expect(screen.queryByText("needs vetting")).not.toBeInTheDocument();
  });

  it("never flags a manual skill", () => {
    renderCard({ ...SKILL, source: "manual", enabled: false });
    expect(screen.queryByText("needs vetting")).not.toBeInTheDocument();
  });
});

describe("SkillCard", () => {
  it("renders name, type, description and agent count", () => {
    renderCard(SKILL);
    expect(screen.getByText("uncovered-branches")).toBeInTheDocument();
    expect(screen.getByText("rubric")).toBeInTheDocument();
    expect(screen.getByText("Use when a PR adds branches without tests.")).toBeInTheDocument();
    expect(screen.getByText("2 agents")).toBeInTheDocument();
  });

  it("uses the singular for one agent", () => {
    renderCard({ ...SKILL, agent_count: 1 });
    expect(screen.getByText("1 agent")).toBeInTheDocument();
  });

  it("toggling calls onToggle and does not open the preview", () => {
    const { onOpen, onToggle } = renderCard(SKILL);
    fireEvent.click(screen.getByRole("switch"));
    expect(onToggle).toHaveBeenCalledWith(false);
    expect(onOpen).not.toHaveBeenCalled();
  });

  it("clicking the card opens the preview", () => {
    const { onOpen } = renderCard(SKILL);
    fireEvent.click(screen.getByText("Use when a PR adds branches without tests."));
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("the skill name is a focusable button that opens the preview once", () => {
    const { onOpen } = renderCard(SKILL);
    const open = screen.getByRole("button", { name: "uncovered-branches" });
    open.focus();
    expect(open).toHaveFocus();
    fireEvent.click(open);
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("names the switch after its skill", () => {
    renderCard(SKILL);
    expect(screen.getByRole("switch", { name: "Enable uncovered-branches" })).toBeInTheDocument();
  });
});
