"use client";

import { useTranslations } from "next-intl";
import { Badge, Markdown } from "@devdigest/ui";
import type { SkillListItem } from "@devdigest/shared";
import { SKILL_TYPE_COLOR } from "../../../../../../../../lib/skill-type-color";
import { isUnvetted } from "../../../../helpers";
import { VettingBadge } from "../../../VettingBadge";
import { s } from "./styles";

export function SkillPreview({ skill }: { skill: SkillListItem }) {
  const t = useTranslations("skills");
  const typeColor = SKILL_TYPE_COLOR[skill.type];
  return (
    <div style={s.body}>
      <div style={s.meta}>
        <Badge mono color={typeColor.color} bg={typeColor.bg}>
          {t(`listItem.type.${skill.type}`)}
        </Badge>
        <span>{t(`listItem.source.${skill.source}`)}</span>
        <span>{t("preview.version", { version: skill.version })}</span>
        {isUnvetted(skill) && <VettingBadge />}
      </div>
      <section>
        <div style={s.label}>{t("preview.descriptionLabel")}</div>
        <p style={s.description}>{skill.description}</p>
      </section>
      <section>
        <div style={s.label}>{t("preview.bodyLabel")}</div>
        <Markdown>{skill.body}</Markdown>
      </section>
    </div>
  );
}
