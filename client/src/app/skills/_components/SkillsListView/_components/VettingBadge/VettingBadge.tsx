"use client";

import { useTranslations } from "next-intl";

const style = {
  fontSize: 11,
  fontWeight: 600,
  padding: "2px 7px",
  borderRadius: 5,
  color: "var(--warn)",
  background: "var(--warn-bg)",
} as const;

export function VettingBadge() {
  const t = useTranslations("skills");
  return (
    <span title={t("listItem.vettingTitle")} style={style}>
      {t("listItem.needsVetting")}
    </span>
  );
}
