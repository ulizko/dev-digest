"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, ErrorState, Icon, MonoLink, SectionLabel, Skeleton } from "@devdigest/ui";
import type { BlastRadiusResponse } from "@devdigest/shared";
import { usePrBlast } from "@/lib/hooks/blast";
import { githubBlobUrl } from "@/lib/github-urls";
import { blastStats } from "./helpers";
import { useReindex } from "./hooks";
import { s } from "./styles";

interface BlastRadiusProps {
  prId: string | null;
  repoId: string;
  repoFullName: string | null;
}

export function BlastRadius({ prId, repoId, repoFullName }: BlastRadiusProps) {
  const t = useTranslations("blast");
  const { data, isError, refetch } = usePrBlast(prId);
  const reindex = useReindex(repoId, prId);

  return (
    <section>
      <SectionLabel icon="Workflow">{t("title")}</SectionLabel>
      {!data && !isError ? (
        <Skeleton height={72} />
      ) : isError || !data ? (
        <ErrorState title={t("error")} onRetry={() => refetch()} />
      ) : (
        <Body blast={data} repoFullName={repoFullName} reindex={reindex} />
      )}
    </section>
  );
}

interface BodyProps {
  blast: BlastRadiusResponse;
  repoFullName: string | null;
  reindex: ReturnType<typeof useReindex>;
}

function Body({ blast, repoFullName, reindex }: BodyProps) {
  const t = useTranslations("blast");
  const stats = blastStats(blast);
  const sha = blast.sha;

  return (
    <>
      {blast.degraded && blast.reason && (
        <div style={s.notice} role="status">
          <Badge color="var(--warn)" bg="transparent" icon="AlertTriangle">
            {t("degraded")}
          </Badge>
          <span style={s.noticeText}>{t(`reason.${blast.reason}`)}</span>
          {blast.reason !== "flag_off" && (
            <Button size="sm" icon="RefreshCw" loading={reindex.running} disabled={!reindex.ready} onClick={reindex.start}>
              {t("resync")}
            </Button>
          )}
        </div>
      )}
      {blast.downstream.length === 0 ? (
        <div style={s.empty}>{t("noDownstream", { count: stats.symbols })}</div>
      ) : (
        <>
          <div style={s.statsRow}>
            <Stat icon="Code" label={t("stat.symbols", { count: stats.symbols })} />
            <Stat icon="CornerDownRight" label={t("stat.callers", { count: stats.callers })} />
            <Stat icon="Globe" label={t("stat.endpoints", { count: stats.endpoints.length })} />
            <Stat icon="Clock" label={t("stat.crons", { count: stats.crons.length })} />
          </div>
          <div style={s.tree}>
            {blast.downstream.map((d, i) => (
              <details key={`${d.file}:${d.symbol}`} open style={i === 0 ? s.groupFirst : s.group}>
                <summary style={s.summary}>
                  <span className="mono" style={s.symbol}>
                    {d.symbol}()
                  </span>
                  <span className="mono" style={s.declFile}>
                    {d.file}
                  </span>
                  <span style={s.count}>{t("callerCount", { count: d.callers.length })}</span>
                </summary>
                <div style={s.body}>
                  {d.callers.map((c) => {
                    const label = `${c.file}:${c.line}`;
                    return (
                      <div key={`${label}:${c.name}`} style={s.caller}>
                        <span style={s.callerPath} title={label}>
                          {sha && repoFullName ? (
                            <MonoLink href={githubBlobUrl(repoFullName, sha, c.file, c.line)}>{label}</MonoLink>
                          ) : (
                            <span className="mono">{label}</span>
                          )}
                        </span>
                        <span className="mono" style={s.callerName}>
                          {c.name}
                        </span>
                      </div>
                    );
                  })}
                  {d.endpoints_affected.length > 0 && (
                    <div style={s.chips}>
                      {d.endpoints_affected.map((e) => (
                        <Badge key={e} mono icon="Globe" color="var(--accent-text)" bg="var(--accent-bg)">
                          {e}
                        </Badge>
                      ))}
                    </div>
                  )}
                  {d.crons_affected.length > 0 && (
                    <div style={s.chips}>
                      {d.crons_affected.map((c) => (
                        <Badge key={c} mono icon="Clock" color="var(--warn)" bg="var(--warn-bg)">
                          {c}
                        </Badge>
                      ))}
                    </div>
                  )}
                </div>
              </details>
            ))}
          </div>
        </>
      )}
    </>
  );
}

function Stat({ icon, label }: { icon: keyof typeof Icon; label: string }) {
  const I = Icon[icon];
  return (
    <span style={s.stat}>
      <I size={14} style={{ color: "var(--text-muted)" }} />
      {label}
    </span>
  );
}
