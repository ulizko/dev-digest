"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, ErrorState, SectionLabel, Skeleton } from "@devdigest/ui";
import type { PrIntent } from "@devdigest/shared";
import { usePrIntent, useRecomputeIntent } from "@/lib/hooks/intent";
import { CONFIDENCE_COLORS } from "./constants";
import { s } from "./styles";

interface IntentCardProps {
  prId: string | null;
}

export function IntentCard({ prId }: IntentCardProps) {
  const t = useTranslations("intent");
  const { data, isError, refetch } = usePrIntent(prId);
  const recompute = useRecomputeIntent(prId);
  const run = () => recompute.mutate();

  return (
    <section>
      <SectionLabel icon="Target">{t("title")}</SectionLabel>
      {!data && !isError ? (
        <Skeleton height={72} />
      ) : isError || !data ? (
        <ErrorState title={t("error")} onRetry={() => refetch()} />
      ) : data.intent === null ? (
        <div style={s.empty}>
          <span>{t("empty")}</span>
          <Button size="sm" icon="Sparkles" loading={recompute.isPending} onClick={run}>
            {t("compute")}
          </Button>
        </div>
      ) : (
        <Body intent={data.intent} stale={data.stale} pending={recompute.isPending} onRecompute={run} />
      )}
    </section>
  );
}

interface BodyProps {
  intent: PrIntent;
  stale: boolean;
  pending: boolean;
  onRecompute: () => void;
}

function Body({ intent, stale, pending, onRecompute }: BodyProps) {
  const t = useTranslations("intent");
  const confidence = CONFIDENCE_COLORS[intent.confidence];
  const model = intent.model ?? t("fallbackModel");
  const time = new Date(intent.computed_at).toLocaleString();

  return (
    <div style={s.card}>
      <div style={s.head}>
        <Badge>{t(`category.${intent.category}`)}</Badge>
        <Badge color={confidence.color} bg={confidence.bg} dot>
          {t(`confidence.${intent.confidence}`)}
        </Badge>
        {stale && (
          <Badge color="var(--warn)" bg="transparent" icon="AlertTriangle">
            {t("stale")}
          </Badge>
        )}
      </div>
      <div style={s.summary}>{intent.intent}</div>
      <ScopeList label={t("inScope")} items={intent.in_scope} />
      <ScopeList label={t("outOfScope")} items={intent.out_of_scope} />
      {intent.sources.length > 0 && (
        <div>
          <div style={s.label}>{t("sources")}</div>
          {intent.sources.map((src) => (
            <div key={`${src.kind}:${src.ref}`} style={src.used ? s.source : s.sourceDim}>
              <span>{t(`sourceKind.${src.kind}`)}</span>
              {src.ref !== src.kind && (
                <span className="mono" style={s.ref}>
                  {src.ref}
                </span>
              )}
              {src.note && <span>({t(`sourceNote.${src.note}`)})</span>}
            </div>
          ))}
        </div>
      )}
      {intent.warnings.map((w) => (
        <div key={w} style={s.warning} role="status">
          {t(`warning.${w}`)}
        </div>
      ))}
      <div style={s.footer}>
        <span>
          {intent.cost_usd === null
            ? t("footerNoCost", { model, time })
            : t("footer", { model, cost: intent.cost_usd, time })}
        </span>
        <span style={s.spacer}>
          <Button size="sm" icon="RefreshCw" loading={pending} disabled={pending} onClick={onRecompute}>
            {t("recompute")}
          </Button>
        </span>
      </div>
    </div>
  );
}

function ScopeList({ label, items }: { label: string; items: string[] }) {
  if (items.length === 0) return null;
  return (
    <div>
      <div style={s.label}>{label}</div>
      <ul style={s.list}>
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </div>
  );
}
