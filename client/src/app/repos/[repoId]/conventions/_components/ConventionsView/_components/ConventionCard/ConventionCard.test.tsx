import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { ConventionCandidate } from "@devdigest/shared";
import messages from "../../../../../../../../../messages/en/conventions.json";
import { ConventionCard } from "./ConventionCard";

const onUpdate = vi.fn();
const onReject = vi.fn();

const candidate = (over: Partial<ConventionCandidate> = {}): ConventionCandidate => ({
  id: "c1",
  rule: "Use named exports",
  evidence_path: "src/a.ts",
  evidence_snippet: "export function a() {}",
  confidence: 0.91,
  accepted: false,
  ...over,
});

function renderCard(c = candidate()) {
  render(
    <NextIntlClientProvider locale="en" messages={{ conventions: messages }}>
      <ConventionCard candidate={c} onUpdate={onUpdate} onReject={onReject} />
    </NextIntlClientProvider>,
  );
}

const button = (name: string) => screen.getByRole("button", { name });

beforeEach(() => {
  onUpdate.mockReset();
  onReject.mockReset();
});
afterEach(cleanup);

describe("ConventionCard", () => {
  it("shows the rule, evidence and confidence", () => {
    renderCard();
    expect(screen.getByText("Use named exports")).toBeTruthy();
    expect(screen.getByText("src/a.ts")).toBeTruthy();
    expect(screen.getByText("export function a() {}")).toBeTruthy();
    expect(screen.getByText("91%")).toBeTruthy();
  });

  it("accepts a pending candidate", () => {
    renderCard();
    fireEvent.click(button("Accept"));
    expect(onUpdate).toHaveBeenCalledWith({ accepted: true });
  });

  it("marks an accepted candidate and undoes it", () => {
    renderCard(candidate({ accepted: true }));
    expect(screen.getByText("Accepted")).toBeTruthy();
    fireEvent.click(button("Undo"));
    expect(onUpdate).toHaveBeenCalledWith({ accepted: false });
    expect(button("Edit")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Reject" })).toBeNull();
  });

  it("edits the rule", () => {
    renderCard();
    fireEvent.click(button("Edit"));
    const box = screen.getByRole("textbox", { name: "Convention rule" }) as HTMLTextAreaElement;
    expect(box.value).toBe("Use named exports");
    fireEvent.change(box, { target: { value: "New rule" } });
    fireEvent.click(button("Save"));
    expect(onUpdate).toHaveBeenCalledWith({ rule: "New rule" });
  });

  it("cancels an edit without sending anything", () => {
    renderCard();
    fireEvent.click(button("Edit"));
    fireEvent.change(screen.getByRole("textbox", { name: "Convention rule" }), { target: { value: "Other" } });
    fireEvent.click(button("Cancel"));
    expect(onUpdate).not.toHaveBeenCalled();
    expect(screen.getByText("Use named exports")).toBeTruthy();
    fireEvent.click(button("Edit"));
    expect((screen.getByRole("textbox", { name: "Convention rule" }) as HTMLTextAreaElement).value).toBe(
      "Use named exports",
    );
  });

  it("rejects", () => {
    renderCard();
    fireEvent.click(button("Reject"));
    expect(onReject).toHaveBeenCalled();
  });
});
