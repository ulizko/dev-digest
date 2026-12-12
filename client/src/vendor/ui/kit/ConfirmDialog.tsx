import React from "react";
import { Button } from "../primitives";
import { Modal } from "./Modal";

/** Confirmation for an irreversible action. Always the topmost layer, so it owns Escape. */
export function ConfirmDialog({
  title,
  body,
  confirmLabel,
  cancelLabel,
  onConfirm,
  onCancel,
}: {
  title: string;
  body?: React.ReactNode;
  confirmLabel: string;
  cancelLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const bodyId = React.useId();

  React.useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onCancel();
    };
    window.addEventListener("keydown", escape, true);
    return () => window.removeEventListener("keydown", escape, true);
  }, [onCancel]);

  return (
    <Modal
      role="alertdialog"
      width={440}
      title={title}
      describedBy={body ? bodyId : undefined}
      onClose={onCancel}
      footer={
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <Button kind="ghost" onClick={onCancel} autoFocus>
            {cancelLabel}
          </Button>
          <Button kind="danger" onClick={onConfirm}>
            {confirmLabel}
          </Button>
        </div>
      }
    >
      {body && (
        <div
          id={bodyId}
          style={{ padding: "18px 24px", fontSize: 14, lineHeight: 1.5, color: "var(--text-secondary)", whiteSpace: "pre-line" }}
        >
          {body}
        </div>
      )}
    </Modal>
  );
}
