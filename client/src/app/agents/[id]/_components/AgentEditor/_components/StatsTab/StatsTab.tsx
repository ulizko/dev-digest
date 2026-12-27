"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { AgentStats } from "@devdigest/shared";
import { EmptyState, MetricCard } from "@devdigest/ui";
import {
  AcceptRateNote,
  CostNote,
  StatsFrame,
  statsStyles as s,
  toStatsQuery,
  useStatsFormat,
  useStatsPeriod,
} from "@/components/agent-stats";
import { useAgentStats } from "@/lib/hooks/agents";

export function StatsTab({ agentId }: { agentId: string }) {
  const period = useStatsPeriod();
  const query = useAgentStats(agentId, toStatsQuery(period.period));
  return (
    <StatsFrame period={period} query={query} excludedRuns={(stats) => stats.excluded_runs}>
      {(stats) => <Values stats={stats} />}
    </StatsFrame>
  );
}

function Values({ stats }: { stats: AgentStats }) {
  const t = useTranslations("agents.stats");
  const format = useStatsFormat();
  if (stats.runs === 0) return <EmptyState icon="BarChart" title={t("emptyTitle")} body={t("emptyBody")} />;
  const rate = format.rate(stats.accept_rate);
  return (
    <div style={s.grid}>
      <MetricCard label={t("runs")} value={stats.runs} />
      <MetricCard
        label={t("totalCost")}
        value={format.cost(stats.total_cost_usd)}
        note={<CostNote unknownRuns={stats.unknown_cost_runs} />}
      />
      <MetricCard label={t("avgCost")} value={format.cost(stats.avg_cost_usd)} note={<CostNote />} />
      <MetricCard label={t("avgDuration")} value={format.duration(stats.avg_duration_ms)} />
      <MetricCard
        label={t("acceptRate")}
        value={stats.accept_rate === null ? <span style={s.smallValue}>{rate}</span> : rate}
        note={<AcceptRateNote accepted={stats.accepted} decisions={stats.decisions} />}
      />
      <MetricCard
        label={t("lastRun")}
        value={stats.last_run_at && <span style={s.smallValue}>{format.moment(stats.last_run_at)}</span>}
      />
    </div>
  );
}
