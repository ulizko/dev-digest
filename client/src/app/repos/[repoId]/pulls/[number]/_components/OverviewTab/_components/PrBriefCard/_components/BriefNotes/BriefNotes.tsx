"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { BriefNote } from "@devdigest/shared";
import { s } from "../../styles";

export function BriefNotes({ notes }: { notes: BriefNote[] }) {
  const t = useTranslations("brief.note");
  if (notes.length === 0) return null;
  return (
    <ul aria-label={t("title")} style={{ ...s.list, ...s.muted, gap: 4 }}>
      {notes.map((n) => (
        <li key={`${n.about}:${n.what}:${n.path ?? ""}`}>
          {t(`${n.about}.${n.what}`, { path: n.path ?? "", count: n.count ?? 0 })}
        </li>
      ))}
    </ul>
  );
}
