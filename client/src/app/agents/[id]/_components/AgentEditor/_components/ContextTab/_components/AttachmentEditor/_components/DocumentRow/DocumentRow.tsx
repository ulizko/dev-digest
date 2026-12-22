"use client";

import { useTranslations } from "next-intl";
import { Button, Checkbox, Icon, IconBtn } from "@devdigest/ui";
import { MAX_DOCUMENT_CHARS } from "@/lib/project-context";
import type { AttachmentRow } from "../../helpers";
import { s } from "./styles";

export function DocumentRow({
  row,
  attachedCount,
  full,
  busy,
  canReorder,
  dropTarget,
  onToggle,
  onMove,
  onPreview,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: {
  row: AttachmentRow;
  attachedCount: number;
  full: boolean;
  busy: boolean;
  canReorder: boolean;
  dropTarget: boolean;
  onToggle: () => void;
  onMove: (delta: -1 | 1) => void;
  onPreview: () => void;
  onDragStart: () => void;
  onDragOver?: () => void;
  onDrop: () => void;
  onDragEnd: () => void;
}) {
  const t = useTranslations("context");
  const { path, position, reason } = row;
  const attached = position !== null;
  const slash = path.lastIndexOf("/");
  return (
    <li
      style={s.row(dropTarget)}
      onDragOver={
        attached && onDragOver
          ? (e) => {
              e.preventDefault();
              e.dataTransfer.dropEffect = "move";
              onDragOver();
            }
          : undefined
      }
      onDrop={(e) => {
        e.preventDefault();
        if (attached) onDrop();
      }}
    >
      {attached && (
        <>
          <span
            draggable={canReorder}
            title={t("attach.dragHandle", { path })}
            aria-hidden
            style={s.grip(canReorder)}
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setData("text/plain", path);
              e.dataTransfer.setDragImage(e.currentTarget.closest("li")!, 0, 0);
              onDragStart();
            }}
            onDragEnd={onDragEnd}
          >
            <Icon.GripVertical size={14} />
          </span>
          <IconBtn icon="ArrowUp" size={24} label={t("attach.moveUp", { path })} onClick={() => onMove(-1)} disabled={!canReorder || position === 0} />
          <IconBtn icon="ArrowDown" size={24} label={t("attach.moveDown", { path })} onClick={() => onMove(1)} disabled={!canReorder || position === attachedCount - 1} />
        </>
      )}
      <Checkbox
        checked={attached}
        onChange={onToggle}
        ariaLabel={t("attach.attach", { path })}
        disabled={busy || (!attached && (full || reason === "too_large"))}
      />
      <span style={s.file}>
        <span className="mono" style={s.name}>
          {path.slice(slash + 1)}
        </span>
        <span style={s.meta}>
          <span>{path.slice(0, Math.max(slash, 0))}</span>
          {row.type && <span>{row.type}</span>}
        </span>
      </span>
      {reason ? (
        <span style={s.reason}>{t(`reason.${reason}`, { limit: MAX_DOCUMENT_CHARS })}</span>
      ) : (
        <>
          <span style={s.tokens}>{t("tokens", { count: row.tokens ?? 0 })}</span>
          <Button kind="ghost" size="sm" aria-label={t("attach.previewOf", { path })} onClick={onPreview}>
            {t("attach.preview")}
          </Button>
        </>
      )}
    </li>
  );
}
