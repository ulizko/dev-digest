"use client";

import { useTranslations } from "next-intl";
import { Badge, Toggle } from "@devdigest/ui";
import type { SkillListItem } from "@devdigest/shared";
import { SKILL_TYPE_COLOR } from "./constants";
import { s } from "./styles";

export function SkillCard({
  skill,
  onOpen,
  onToggle,
}: {
  skill: SkillListItem;
  onOpen: () => void;
  onToggle: (enabled: boolean) => void;
}) {
  const t = useTranslations("skills");
  const typeColor = SKILL_TYPE_COLOR[skill.type];
  return (
    <div onClick={onOpen} style={s.card(skill.enabled)}>
      <div style={s.headerRow}>
        <span style={s.name} title={skill.name}>
          {skill.name}
        </span>
        <div onClick={(e) => e.stopPropagation()}>
          <Toggle on={skill.enabled} onChange={onToggle} size={14} label={t("card.toggleLabel")} />
        </div>
      </div>
      <p style={s.description}>{skill.description}</p>
      <div style={s.footer}>
        <Badge mono color={typeColor.color} bg={typeColor.bg}>
          {t(`listItem.type.${skill.type}`)}
        </Badge>
        <span>{t("card.agentCount", { count: skill.agent_count })}</span>
      </div>
    </div>
  );
}
