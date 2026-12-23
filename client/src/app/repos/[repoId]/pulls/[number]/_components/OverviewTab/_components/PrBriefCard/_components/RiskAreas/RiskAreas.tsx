"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, SectionLabel } from "@devdigest/ui";
import type { PrBrief } from "@devdigest/shared";
import type { DiffTarget } from "@/components/diff-viewer";
import { SEVERITY_META, SEVERITY_ORDER } from "../../constants";
import { s } from "../../styles";

type OpenFile = (target: DiffTarget) => void;

export function RiskAreas({ risks, onOpenFile }: { risks: PrBrief["risks"]; onOpenFile: OpenFile }) {
  const t = useTranslations("brief");
  const sorted = [...risks].sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity]);
  return (
    <div style={s.box}>
      <SectionLabel icon="AlertTriangle">{t("block.risks")}</SectionLabel>
      {sorted.length === 0 ? (
        <div style={s.muted}>{t("noRisks")}</div>
      ) : (
        <ul style={s.list}>
          {sorted.map((risk, i) => (
            <RiskItem key={`${i}:${risk.title}`} risk={risk} onOpenFile={onOpenFile} />
          ))}
        </ul>
      )}
    </div>
  );
}

function RiskItem({ risk, onOpenFile }: { risk: PrBrief["risks"][number]; onOpenFile: OpenFile }) {
  const t = useTranslations("brief");
  const [open, setOpen] = React.useState(false);
  const meta = SEVERITY_META[risk.severity];
  const SeverityIcon = Icon[meta.icon];
  return (
    <li style={s.risk}>
      <button type="button" aria-expanded={open} style={s.riskToggle} onClick={() => setOpen(!open)}>
        <span role="img" aria-label={t(`severity.${risk.severity}`)} style={{ color: meta.color, display: "inline-flex" }}>
          <SeverityIcon size={14} />
        </span>
        <span style={s.riskTitle}>{risk.title}</span>
        <Icon.ChevronDown size={14} style={{ transform: open ? "rotate(180deg)" : "none" }} />
      </button>
      <div style={s.files}>
        {risk.file_refs.map((path) => (
          <button key={path} type="button" className="mono" style={s.link} onClick={() => onOpenFile({ path })}>
            {path}
          </button>
        ))}
      </div>
      {open && <p style={s.text}>{risk.explanation}</p>}
    </li>
  );
}
