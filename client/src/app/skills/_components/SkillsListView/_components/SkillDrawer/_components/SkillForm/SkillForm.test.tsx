import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { SkillDraft } from "../../../../../../../../lib/hooks/skills";
import messages from "../../../../../../../../../messages/en/skills.json";
import { SkillForm } from "./SkillForm";

const value: SkillDraft = { name: "edge-cases", description: "Use when…", type: "rubric", body: "# Edge" };

function renderForm(isEdit: boolean, onChange = vi.fn()) {
  render(
    <NextIntlClientProvider locale="en" messages={{ skills: messages }}>
      <SkillForm value={value} onChange={onChange} isEdit={isEdit} />
    </NextIntlClientProvider>,
  );
  return onChange;
}

afterEach(cleanup);

describe("SkillForm", () => {
  it("names every field for assistive tech", () => {
    renderForm(false);
    expect(screen.getByRole("textbox", { name: "Name" })).toHaveValue("edge-cases");
    expect(screen.getByRole("textbox", { name: "Description" })).toHaveValue("Use when…");
    expect(screen.getByRole("textbox", { name: "Skill body (Markdown)" })).toHaveValue("# Edge");
    const type = screen.getByRole("combobox", { name: "Type" });
    expect(within(type).getAllByRole("option").map((o) => o.textContent)).toEqual([
      "rubric",
      "convention",
      "security",
      "custom",
    ]);
  });

  it("tells the user to write the description as a directive", () => {
    renderForm(false);
    expect(screen.getByText(/write it as a directive/)).toBeInTheDocument();
  });

  it("shows the new-version hint only when editing", () => {
    renderForm(false);
    expect(screen.queryByText(/creates a new immutable version/)).not.toBeInTheDocument();
    cleanup();
    renderForm(true);
    expect(screen.getByText(/creates a new immutable version/)).toBeInTheDocument();
  });

  it("reports edits through onChange", () => {
    const onChange = renderForm(false);
    fireEvent.change(screen.getByRole("textbox", { name: "Name" }), { target: { value: "x" } });
    expect(onChange).toHaveBeenLastCalledWith({ ...value, name: "x" });
    fireEvent.change(screen.getByRole("combobox", { name: "Type" }), { target: { value: "security" } });
    expect(onChange).toHaveBeenLastCalledWith({ ...value, type: "security" });
  });
});
