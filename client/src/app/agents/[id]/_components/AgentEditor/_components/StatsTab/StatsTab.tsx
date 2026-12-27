"use client";

import React from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import type { AgentStats } from "@devdigest/shared";
import { Badge, EmptyState, ErrorState, MetricCard, Skeleton } from "@devdigest/ui";
import { useAgentStats } from "@/lib/hooks/agents";
import { formatCost } from "@/lib/format-cost";
import { PeriodPicker } from "./_components/PeriodPicker";
import { parseDay, parsePeriod, toStatsQuery, withPeriod, type Period } from "./helpers";
import { s } from "./styles";

const SMALL_SAMPLE_BELOW = 10;

export function StatsTab({ agentId }: { agentId: string }) {
  const t = useTranslations("agents.stats");
  const router = useRouter();
  const search = useSearchParams();
  const { period, invalid } = parsePeriod(search);
  const { data, isFetching, isError, refetch } = useAgentStats(agentId, toStatsQuery(period));

  return (
    <div style={s.wrap}>
      <PeriodPicker period={period} onApply={(next) => router.replace(`/agents/${agentId}?${withPeriod(search, next)}`)} />
      {invalid && <div style={s.notice}>{t("period.invalidAddress")}</div>}
      {isFetching ? (
        <div role="status" aria-label={t("loading")} style={s.grid}>
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} height={96} />
          ))}
        </div>
      ) : isError || !data ? (
        <ErrorState title={t("errorTitle")} body={t("errorBody")} retryLabel={t("retry")} onRetry={() => refetch()} />
      ) : (
        <Loaded stats={data} period={period} />
      )}
    </div>
  );
}

function Loaded({ stats, period }: { stats: AgentStats; period: Period }) {
  const t = useTranslations("agents.stats");
  const format = useFormatter();
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  const shownPeriod =
    typeof period === "string"
      ? format.dateTimeRange(new Date(stats.period_start), new Date(stats.period_end), {
          timeZone,
          year: "numeric",
          month: "short",
          day: "numeric",
          hour: "numeric",
          minute: "2-digit",
          timeZoneName: "short",
        })
      : format.dateTimeRange(parseDay(period.from)!, parseDay(period.to)!, {
          timeZone,
          year: "numeric",
          month: "long",
          day: "numeric",
        });
  const cost = (usd: number | null) => (usd === null ? t("unknown") : formatCost(usd));

  return (
    <>
      <div style={s.meta}>
        <span>{shownPeriod}</span>
        <span>{t("excluded", { count: stats.excluded_runs })}</span>
      </div>
      {stats.runs === 0 ? (
        <EmptyState icon="BarChart" title={t("emptyTitle")} body={t("emptyBody")} />
      ) : (
        <div style={s.grid}>
          <MetricCard label={t("runs")} value={stats.runs} />
          <MetricCard
            label={t("totalCost")}
            value={cost(stats.total_cost_usd)}
            note={
              <div style={s.note}>
                <span>{t("estimate")}</span>
                {stats.unknown_cost_runs > 0 && <span>{t("unknownCost", { count: stats.unknown_cost_runs })}</span>}
              </div>
            }
          />
          <MetricCard label={t("avgCost")} value={cost(stats.avg_cost_usd)} note={t("estimate")} />
          <MetricCard
            label={t("avgDuration")}
            value={
              stats.avg_duration_ms === null
                ? t("unknown")
                : format.number(stats.avg_duration_ms / 1000, { style: "unit", unit: "second", maximumFractionDigits: 1 })
            }
          />
          <MetricCard
            label={t("acceptRate")}
            value={
              stats.accept_rate === null ? (
                <span style={s.smallValue}>{t("noDecisions")}</span>
              ) : (
                format.number(stats.accept_rate, { style: "percent" })
              )
            }
            note={
              stats.accept_rate !== null && (
                <div style={s.note}>
                  <span>{t("decisions", { accepted: stats.accepted, count: stats.decisions })}</span>
                  {stats.decisions < SMALL_SAMPLE_BELOW && <Badge icon="AlertTriangle">{t("smallSample")}</Badge>}
                </div>
              )
            }
          />
          <MetricCard
            label={t("lastRun")}
            value={
              stats.last_run_at && (
                <span style={s.smallValue}>
                  {format.dateTime(new Date(stats.last_run_at), { timeZone, dateStyle: "medium", timeStyle: "short" })}
                </span>
              )
            }
          />
        </div>
      )}
    </>
  );
}
