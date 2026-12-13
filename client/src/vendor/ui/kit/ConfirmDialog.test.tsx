import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { ConfirmDialog } from "./ConfirmDialog";

afterEach(cleanup);

function renderDialog() {
  const onConfirm = vi.fn();
  const onCancel = vi.fn();
  render(
    <ConfirmDialog
      title="Delete agent?"
      body="This cannot be undone."
      confirmLabel="Delete"
      cancelLabel="Cancel"
      onConfirm={onConfirm}
      onCancel={onCancel}
    />,
  );
  return { onConfirm, onCancel };
}

describe("ConfirmDialog", () => {
  it("is a named alert dialog described by its body, with focus on Cancel", () => {
    renderDialog();
    const dialog = screen.getByRole("alertdialog", { name: "Delete agent?" });
    expect(dialog).toHaveAccessibleDescription("This cannot be undone.");
    expect(screen.getByRole("button", { name: "Cancel" })).toHaveFocus();
  });

  it("confirms and cancels", () => {
    const { onConfirm, onCancel } = renderDialog();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    expect(onConfirm).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("cancels on Escape and keeps it from listeners below", () => {
    const below = vi.fn();
    document.addEventListener("keydown", below);
    const { onCancel } = renderDialog();
    fireEvent.keyDown(document, { key: "Escape" });
    document.removeEventListener("keydown", below);
    expect(onCancel).toHaveBeenCalledOnce();
    expect(below).not.toHaveBeenCalled();
  });
});
