import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ConventionCandidate } from "@devdigest/shared";
import messages from "../../../../../../../../../messages/en/conventions.json";

const mutate = vi.fn();
const notifySuccess = vi.fn();
vi.mock("../../../../../../../../lib/hooks/conventions", () => ({
  useCreateConventionSkill: () => ({ mutate, isPending: false }),
}));
vi.mock("../../../../../../../../lib/toast", () => ({ notify: { success: (m: string) => notifySuccess(m) } }));

import { ConventionSkillModal } from "./ConventionSkillModal";

const ACCEPTED: ConventionCandidate[] = [
  { id: "c1", rule: "Use named exports", evidence_path: "src/a.ts", evidence_snippet: "x", evidence_location: null, confidence: 0.9, accepted: true },
];
const onClose = vi.fn();

function renderModal() {
  render(
    <NextIntlClientProvider locale="en" messages={{ conventions: messages }}>
      <ConventionSkillModal repoId="r1" fullName="acme/api" accepted={ACCEPTED} onClose={onClose} />
    </NextIntlClientProvider>,
  );
}

const field = (name: string) => screen.getByRole("textbox", { name }) as HTMLInputElement | HTMLTextAreaElement;
const button = (name: string) => screen.getByRole("button", { name });

beforeEach(() => {
  mutate.mockReset();
  notifySuccess.mockReset();
  onClose.mockReset();
});
afterEach(cleanup);

describe("ConventionSkillModal", () => {
  it("prefills name, description and body", () => {
    renderModal();
    expect(field("Name").value).toBe("repo-conventions");
    expect(field("Description").value).toBe("Coding conventions extracted from acme/api.");
    expect(field("Skill body").value).toBe("# Conventions in acme/api\n\n- Use named exports (`src/a.ts`)\n");
  });

  it("saves the edited fields, then confirms and closes", () => {
    renderModal();
    fireEvent.change(field("Name"), { target: { value: "acme-rules" } });
    fireEvent.change(field("Skill body"), { target: { value: "# Edited" } });
    fireEvent.click(button("Save skill"));
    const [input, opts] = mutate.mock.calls[0]!;
    expect(input).toEqual({ name: "acme-rules", description: "Coding conventions extracted from acme/api.", body: "# Edited" });
    opts.onSuccess({ name: "acme-rules" });
    expect(notifySuccess).toHaveBeenCalledWith('Saved skill "acme-rules" — link it to an agent in its Skills tab');
    expect(onClose).toHaveBeenCalled();
  });

  describe("convention selection", () => {
    const TWO: ConventionCandidate[] = [
      ...ACCEPTED,
      { id: "c2", rule: "Wrap errors in AppError", evidence_path: "src/b.ts", evidence_snippet: "y", evidence_location: null, confidence: 0.8, accepted: true },
    ];
    const renderTwo = () =>
      render(
        <NextIntlClientProvider locale="en" messages={{ conventions: messages }}>
          <ConventionSkillModal repoId="r1" fullName="acme/api" accepted={TWO} onClose={onClose} />
        </NextIntlClientProvider>,
      );
    const box = (name: string) => screen.getByRole("checkbox", { name });

    it("starts with every convention selected in the body", () => {
      renderTwo();
      expect(screen.getAllByRole("checkbox").map((c) => c.getAttribute("aria-checked"))).toEqual(["true", "true"]);
      expect(screen.getByText("Conventions (2 of 2)")).toBeTruthy();
      expect(field("Skill body").value).toContain("Use named exports");
      expect(field("Skill body").value).toContain("Wrap errors in AppError");
    });

    it("rebuilds the body from the selection", () => {
      renderTwo();
      fireEvent.click(box("Use named exports"));
      expect(screen.getByText("Conventions (1 of 2)")).toBeTruthy();
      expect(field("Skill body").value).toBe("# Conventions in acme/api\n\n- Wrap errors in AppError (`src/b.ts`)\n");
    });

    it("Clear all disables Save and turns into Select all", () => {
      renderTwo();
      fireEvent.click(button("Clear all"));
      expect(screen.getByText("Conventions (0 of 2)")).toBeTruthy();
      expect((button("Save skill") as HTMLButtonElement).disabled).toBe(true);
      fireEvent.click(button("Select all"));
      expect(screen.getByText("Conventions (2 of 2)")).toBeTruthy();
    });

    it("saves only the selected conventions", () => {
      renderTwo();
      fireEvent.click(box("Wrap errors in AppError"));
      fireEvent.click(button("Save skill"));
      expect(mutate.mock.calls[0]![0].body).toBe("# Conventions in acme/api\n\n- Use named exports (`src/a.ts`)\n");
    });
  });

  it("closes on Cancel without saving", () => {
    renderModal();
    fireEvent.click(button("Cancel"));
    expect(onClose).toHaveBeenCalled();
    expect(mutate).not.toHaveBeenCalled();
  });

  it("closes on Escape without saving", () => {
    renderModal();
    fireEvent.keyDown(document, { key: "Escape" });
    expect(onClose).toHaveBeenCalled();
    expect(mutate).not.toHaveBeenCalled();
  });
});
