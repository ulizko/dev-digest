"use client";

import { useTranslations } from "next-intl";
import type { Skill } from "@devdigest/shared";
import { s } from "./styles";

/** The block exactly as run-executor injects it (`### name\nbody`), with the trace's chars/4 token estimate. */
export function PreviewTab({ skill }: { skill: Skill }) {
  const t = useTranslations("skills");
  const block = `### ${skill.name}\n${skill.body}`;
  return (
    <section style={s.wrap}>
      <div style={s.head}>
        <span style={s.label}>{t("editor.promptLabel")}</span>
        <span className="mono" style={s.tokens}>
          {t("editor.tokens", { count: Math.ceil(block.length / 4) })}
        </span>
        <span style={s.tokens}>{t(`listItem.source.${skill.source}`)}</span>
      </div>
      <p style={s.hint}>{t("editor.promptHint")}</p>
      <pre className="mono" style={s.block}>
        {block}
      </pre>
    </section>
  );
}
