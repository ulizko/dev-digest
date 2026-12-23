"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, Button, ErrorState, SectionLabel, Skeleton } from "@devdigest/ui";
import type { PrBrief, ReviewRecord } from "@devdigest/shared";
import type { DiffTarget } from "@/components/diff-viewer";
import { useGenerateBrief, usePrBrief } from "@/lib/hooks/brief";
import { usePrReviews } from "@/lib/hooks/reviews";
import { formatCost } from "@/lib/format-cost";
import { VerdictBanner } from "../../../VerdictBanner";
import { bannerReview, errorKey } from "./helpers";
import { RiskAreas } from "./_components/RiskAreas";
import { ReviewFocus } from "./_components/ReviewFocus";
import { BriefNotes } from "./_components/BriefNotes";
import { s } from "./styles";

interface PrBriefCardProps {
  prId: string | null;
  headSha: string;
  intent: React.ReactNode;
  blast: React.ReactNode;
  onOpenFile: (target: DiffTarget) => void;
}

export function PrBriefCard({ prId, headSha, intent, blast, onOpenFile }: PrBriefCardProps) {
  const t = useTranslations("brief");
  const { data, isError, refetch } = usePrBrief(prId, headSha);
  const { generate, pending, error } = useGenerateBrief(prId);
  const { data: reviews } = usePrReviews(prId);
  const brief = data?.brief ?? null;

  return (
    <section style={s.root}>
      <div>
        <SectionLabel icon="FileText">{t("title")}</SectionLabel>
        {error && (
          <ErrorState
            title={t("error.title")}
            body={t(`error.${errorKey(error)}`)}
            retryLabel={t("retry")}
            onRetry={generate}
          />
        )}
        {isError && <ErrorState title={t("loadError")} retryLabel={t("retry")} onRetry={() => refetch()} />}
        {brief ? (
          <Summary
            brief={brief}
            outdated={!!data?.outdated}
            review={bannerReview(reviews ?? [])}
            pending={pending}
            onRefresh={generate}
          />
        ) : pending ? (
          <div role="status" aria-label={t("generating")}>
            <Skeleton height={120} />
          </div>
        ) : !data ? (
          !isError && <Skeleton height={72} />
        ) : (
          !isError && (
            <div style={s.empty}>
              <span>{t("empty")}</span>
              <Button size="sm" icon="Sparkles" onClick={generate}>
                {t("generate")}
              </Button>
            </div>
          )
        )}
      </div>

      <div style={s.columns}>
        <div style={s.column}>
          {intent}
          {brief && <RiskAreas risks={brief.risks} onOpenFile={onOpenFile} />}
        </div>
        <div style={s.column}>{blast}</div>
      </div>

      {brief && (
        <>
          <ReviewFocus items={brief.review_focus} onOpenFile={onOpenFile} />
          <BriefNotes notes={brief.notes} />
        </>
      )}
    </section>
  );
}

interface SummaryProps {
  brief: PrBrief;
  outdated: boolean;
  review: ReviewRecord | null;
  pending: boolean;
  onRefresh: () => void;
}

function Summary({ brief, outdated, review, pending, onRefresh }: SummaryProps) {
  const t = useTranslations("brief");
  const tokens = (n: number | null) => (n === null ? t("notReported") : n.toLocaleString("en-US"));
  const content = (
    <>
      <p style={s.summary}>{brief.summary}</p>
      <div style={s.meta}>
        {outdated && (
          <Badge color="var(--warn)" bg="transparent" icon="AlertTriangle">
            {t("outdated")}
          </Badge>
        )}
        <span className="tnum">{t("cost", { value: brief.cost_usd === null ? t("notReported") : formatCost(brief.cost_usd) })}</span>
        <span className="tnum">{t("tokensIn", { value: tokens(brief.tokens_in) })}</span>
        <span className="tnum">{t("tokensOut", { value: tokens(brief.tokens_out) })}</span>
        <span style={s.refresh}>
          <Button
            size="sm"
            kind="ghost"
            icon="RefreshCw"
            loading={pending}
            aria-label={t("refresh")}
            title={t("refresh")}
            onClick={onRefresh}
          />
        </span>
      </div>
    </>
  );
  if (!review) return <div style={s.box}>{content}</div>;
  return (
    <VerdictBanner
      verdict={review.verdict ?? "comment"}
      summary={null}
      score={review.score}
      findingsCount={review.findings.length}
      blockers={review.findings.filter((f) => f.severity === "CRITICAL" && !f.dismissed_at).length}
      agentName={review.agent_name}
    >
      {content}
    </VerdictBanner>
  );
}
