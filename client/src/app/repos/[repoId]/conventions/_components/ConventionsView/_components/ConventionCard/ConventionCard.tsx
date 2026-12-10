"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, ProgressBar, Textarea } from "@devdigest/ui";
import type { ConventionCandidate, ConventionUpdate } from "@devdigest/shared";
import { githubBlobUrl } from "../../../../../../../../lib/github-urls";
import { s } from "./styles";

const HIGH_CONFIDENCE = 0.8;

function evidenceLabel({ evidence_path, evidence_location: loc }: ConventionCandidate): string {
  if (!loc) return evidence_path;
  return loc.start_line === loc.end_line
    ? `${evidence_path}:${loc.start_line}`
    : `${evidence_path}:${loc.start_line}–${loc.end_line}`;
}

export function ConventionCard({
  candidate,
  repo,
  onUpdate,
  onReject,
}: {
  candidate: ConventionCandidate;
  repo: { fullName: string; defaultBranch: string } | null;
  onUpdate: (patch: ConventionUpdate) => void;
  onReject: () => void;
}) {
  const t = useTranslations("conventions");
  const [draft, setDraft] = React.useState<string | null>(null);
  const percent = Math.round(candidate.confidence * 100);
  const color = candidate.confidence >= HIGH_CONFIDENCE ? "var(--ok)" : "var(--warn)";

  const save = () => {
    onUpdate({ rule: draft!.trim() });
    setDraft(null);
  };
  const editButton = (
    <Button size="sm" icon="Edit" onClick={() => setDraft(candidate.rule)}>
      {t("card.edit")}
    </Button>
  );

  return (
    <div style={s.card(candidate.accepted)}>
      {draft === null ? (
        <p style={s.rule}>{candidate.rule}</p>
      ) : (
        <Textarea value={draft} onChange={setDraft} rows={3} label={t("card.ruleLabel")} />
      )}
      <div style={s.evidence}>
        <span style={s.evidenceLabel}>{t("card.evidence")}</span>
        {repo ? (
          <a
            style={s.path}
            href={githubBlobUrl(
              repo.fullName,
              candidate.evidence_location?.sha ?? repo.defaultBranch,
              candidate.evidence_path,
              candidate.evidence_location?.start_line,
              candidate.evidence_location?.end_line,
            )}
            target="_blank"
            rel="noreferrer"
          >
            {evidenceLabel(candidate)}
          </a>
        ) : (
          <code style={s.path}>{evidenceLabel(candidate)}</code>
        )}
        <pre style={s.snippet}>{candidate.evidence_snippet}</pre>
      </div>
      <div style={s.confidence}>
        <span>{t("card.confidence")}</span>
        <div style={s.bar}>
          <ProgressBar value={percent} color={color} />
        </div>
        <span>{percent}%</span>
      </div>
      <div style={s.actions}>
        {draft !== null ? (
          <>
            <Button size="sm" kind="primary" disabled={!draft.trim()} onClick={save}>
              {t("card.save")}
            </Button>
            <Button size="sm" onClick={() => setDraft(null)}>
              {t("card.cancel")}
            </Button>
          </>
        ) : candidate.accepted ? (
          <>
            <Badge icon="Check" color="var(--ok)" bg="var(--ok-bg)">
              {t("card.accepted")}
            </Badge>
            <Button size="sm" onClick={() => onUpdate({ accepted: false })}>
              {t("card.undo")}
            </Button>
            {editButton}
          </>
        ) : (
          <>
            <Button size="sm" kind="primary" icon="Check" onClick={() => onUpdate({ accepted: true })}>
              {t("card.accept")}
            </Button>
            {editButton}
            <Button size="sm" icon="X" onClick={onReject}>
              {t("card.reject")}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
