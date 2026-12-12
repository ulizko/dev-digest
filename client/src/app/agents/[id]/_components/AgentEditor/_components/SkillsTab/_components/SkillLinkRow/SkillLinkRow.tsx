"use client";

import { useTranslations } from "next-intl";
import { Badge, Checkbox, Icon, IconBtn } from "@devdigest/ui";
import type { SkillListItem } from "@devdigest/shared";
import { SKILL_TYPE_COLOR } from "../../../../../../../../../lib/skill-type-color";
import { s } from "./styles";

export function SkillLinkRow({
  skill,
  enabled,
  isFirst,
  isLast,
  busy,
  dropTarget,
  onToggle,
  onMove,
  onUnlink,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: {
  skill: SkillListItem;
  enabled: boolean;
  isFirst: boolean;
  isLast: boolean;
  busy: boolean;
  dropTarget: boolean;
  onToggle: () => void;
  onMove: (delta: -1 | 1) => void;
  onUnlink: () => void;
  onDragStart: () => void;
  onDragOver?: () => void;
  onDrop: () => void;
  onDragEnd: () => void;
}) {
  const t = useTranslations("agents");
  const ts = useTranslations("skills");
  const typeColor = SKILL_TYPE_COLOR[skill.type];
  const name = skill.name;
  return (
    <li
      style={s.row(enabled && skill.enabled, dropTarget)}
      onDragOver={
        onDragOver &&
        ((e) => {
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          onDragOver();
        })
      }
      onDrop={(e) => {
        e.preventDefault();
        onDrop();
      }}
    >
      <span
        draggable={!busy}
        title={t("skills.dragHandle", { name })}
        aria-hidden
        style={s.grip(busy)}
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", name);
          e.dataTransfer.setDragImage(e.currentTarget.closest("li")!, 0, 0);
          onDragStart();
        }}
        onDragEnd={onDragEnd}
      >
        <Icon.GripVertical size={14} />
      </span>
      <IconBtn icon="ArrowUp" size={24} label={t("skills.moveUp", { name })} onClick={() => onMove(-1)} disabled={busy || isFirst} />
      <IconBtn icon="ArrowDown" size={24} label={t("skills.moveDown", { name })} onClick={() => onMove(1)} disabled={busy || isLast} />
      <Checkbox checked={enabled} onChange={onToggle} ariaLabel={t("skills.enableFor", { name })} disabled={busy} />
      <span className="mono" style={s.name}>
        {name}
      </span>
      <Badge mono color={typeColor.color} bg={typeColor.bg}>
        {ts(`listItem.type.${skill.type}`)}
      </Badge>
      {!skill.enabled && <span style={s.globalOff}>{t("skills.disabledGlobally")}</span>}
      <span style={s.spacer} />
      <IconBtn icon="X" size={24} label={t("skills.unlink", { name })} onClick={onUnlink} disabled={busy} danger />
    </li>
  );
}
