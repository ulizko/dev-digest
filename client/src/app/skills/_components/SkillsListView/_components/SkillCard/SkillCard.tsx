"use client";

import { useTranslations } from "next-intl";
import { Badge, Toggle } from "@devdigest/ui";
import type { SkillListItem } from "@devdigest/shared";
import { SKILL_TYPE_COLOR } from "../../../../../../lib/skill-type-color";
import { isUnvetted } from "../../../../../../lib/skill-trust";
import { VettingBadge } from "../VettingBadge";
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
        <button type="button" style={s.name} title={skill.name}>
          {skill.name}
        </button>
        <div onClick={(e) => e.stopPropagation()}>
          <Toggle on={skill.enabled} onChange={onToggle} size={14} label={t("card.toggleLabel", { name: skill.name })} />
        </div>
      </div>
      <p style={s.description}>{skill.description}</p>
      <div style={s.footer}>
        <Badge mono color={typeColor.color} bg={typeColor.bg}>
          {t(`listItem.type.${skill.type}`)}
        </Badge>
        {isUnvetted(skill) && <VettingBadge />}
        <span>{t("card.agentCount", { count: skill.agent_count })}</span>
      </div>
    </div>
  );
}
