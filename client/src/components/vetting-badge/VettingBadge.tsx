"use client";

import { useTranslations } from "next-intl";
import { s } from "./styles";

export function VettingBadge() {
  const t = useTranslations("skills");
  return (
    <span title={t("listItem.vettingTitle")} style={s.badge}>
      {t("listItem.needsVetting")}
    </span>
  );
}
