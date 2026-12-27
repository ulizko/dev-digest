"use client";

import { useTranslations } from "next-intl";
import { s } from "./styles";

export function CostNote({ unknownRuns = 0 }: { unknownRuns?: number }) {
  const t = useTranslations("agents.stats");
  return (
    <div style={s.note}>
      <span>{t("estimate")}</span>
      {unknownRuns > 0 && <span>{t("unknownCost", { count: unknownRuns })}</span>}
    </div>
  );
}
