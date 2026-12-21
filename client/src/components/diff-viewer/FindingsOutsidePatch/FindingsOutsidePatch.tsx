"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { FindingRecord } from "@devdigest/shared";
import { cs } from "../comments";

export function FindingsOutsidePatch({
  findings,
  renderFinding,
}: {
  findings: FindingRecord[];
  renderFinding: (f: FindingRecord) => React.ReactNode;
}) {
  const t = useTranslations("shell.diffViewer");
  if (findings.length === 0) return null;
  return (
    <div style={cs.outdatedWrap}>
      <span style={cs.outdatedTitle}>{t("outsidePatchTitle", { count: findings.length })}</span>
      {findings.map((f) => (
        <React.Fragment key={f.id}>{renderFinding(f)}</React.Fragment>
      ))}
    </div>
  );
}
