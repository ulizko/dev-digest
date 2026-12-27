"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { AgentPerf } from "@devdigest/shared";
import { Donut, EmptyState, MetricCard, type DonutSegment } from "@devdigest/ui";
import { AppShell } from "@/components/app-shell";
import {
  AcceptRateNote,
  CostNote,
  StatsFrame,
  statsStyles,
  toStatsQuery,
  useStatsFormat,
  useStatsPeriod,
} from "@/components/agent-stats";
import { PageContainer } from "@/components/page-shell";
import { useAgentPerformance } from "@/lib/hooks/agents";
import { AgentTable, DEFAULT_SORT, nextSort } from "./_components/AgentTable";
import { mostActive, toSegments } from "./helpers";
import { s } from "./styles";

export function AgentPerformanceView() {
  const t = useTranslations("agentPerformance");
  const period = useStatsPeriod();
  const query = useAgentPerformance(toStatsQuery(period.period));
  const [sort, setSort] = React.useState(DEFAULT_SORT);
  return (
    <AppShell crumb={[{ label: t("title") }]}>
      <PageContainer title={t("title")} subtitle={t("subtitle")}>
        <StatsFrame period={period} query={query} excludedRuns={(perf) => perf.totals.excluded_runs}>
          {(perf) =>
            perf.totals.runs === 0 ? (
              <EmptyState icon="BarChart" title={t("empty.title")} body={t("empty.body")} />
            ) : (
              <>
                <Cards perf={perf} />
                <AgentTable
                  agents={perf.agents}
                  period={period.period}
                  sort={sort}
                  onSort={(column) => setSort(nextSort(sort, column))}
                />
                <CostBreakdown perf={perf} />
              </>
            )
          }
        </StatsFrame>
      </PageContainer>
    </AppShell>
  );
}

function Cards({ perf: { totals, agents } }: { perf: AgentPerf }) {
  const t = useTranslations("agentPerformance.cards");
  const format = useStatsFormat();
  const active = mostActive(agents);
  const rate = format.rate(totals.accept_rate);
  return (
    <div style={statsStyles.grid}>
      <MetricCard label={t("totalRuns")} value={totals.runs} />
      <MetricCard
        label={t("totalCost")}
        value={format.cost(totals.total_cost_usd)}
        note={<CostNote unknownRuns={totals.unknown_cost_runs} />}
      />
      <MetricCard
        label={t("acceptRate")}
        value={totals.accept_rate === null ? <span style={statsStyles.smallValue}>{rate}</span> : rate}
        note={<AcceptRateNote accepted={totals.accepted} decisions={totals.decisions} />}
      />
      <MetricCard
        label={t("mostActive")}
        value={<span style={s.agentName}>{active ? active.agent_name : t("noneActive")}</span>}
        note={
          active && (
            <div style={statsStyles.note}>
              <span>{t("activeRuns", { count: active.runs, rate: format.rate(active.accept_rate) })}</span>
              <AcceptRateNote accepted={active.accepted} decisions={active.decisions} />
            </div>
          )
        }
      />
    </div>
  );
}

function CostBreakdown({ perf }: { perf: AgentPerf }) {
  const t = useTranslations("agentPerformance");
  const { cost } = useStatsFormat();
  const agents = perf.agents
    .filter((agent) => agent.runs > 0)
    .map((agent) => ({ label: agent.agent_name ?? t("deletedAgents"), cost: agent.total_cost_usd }));
  const models = perf.cost_by_model.map(({ model, total_cost_usd }) => ({
    label: model ?? t("unknownModel"),
    cost: total_cost_usd,
  }));
  return (
    <div style={s.breakdown}>
      <CostDonut title={t("byAgent")} segments={toSegments(agents, cost)} />
      <CostDonut title={t("byModel")} segments={toSegments(models, cost)} />
    </div>
  );
}

function CostDonut({ title, segments }: { title: string; segments: DonutSegment[] }) {
  const t = useTranslations("agentPerformance");
  const id = React.useId();
  return (
    <section aria-labelledby={id} style={s.card}>
      <h2 style={s.h2}>
        {t("costBreakdown")} · <span id={id}>{title}</span>
      </h2>
      <Donut segments={segments} />
      <div style={s.estimate}>
        <CostNote />
      </div>
    </section>
  );
}
