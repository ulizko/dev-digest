"use client";

import { useTranslations } from "next-intl";
import { Badge } from "@devdigest/ui";
import { MIN_DECISIONS } from "./constants";
import { s } from "./styles";

/** The counts behind an accept rate; nothing without decisions. */
export function AcceptRateNote({ accepted, decisions }: { accepted: number; decisions: number }) {
  const t = useTranslations("agents.stats");
  if (decisions === 0) return null;
  return (
    <div style={s.note}>
      <span>{t("decisions", { accepted, count: decisions })}</span>
      {decisions < MIN_DECISIONS && <Badge icon="AlertTriangle">{t("smallSample")}</Badge>}
    </div>
  );
}
