"use client";

import React from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import type { AgentPerfRow } from "@devdigest/shared";
import { Button } from "@devdigest/ui";
import { AcceptRateNote, CostNote, useStatsFormat, withPeriod, type Period } from "@/components/agent-stats";
import { sortAgents, type Sort, type SortColumn } from "./helpers";
import { s } from "./styles";

const SORTABLE: SortColumn[] = ["runs", "avg_cost_usd", "avg_duration_ms", "accept_rate", "last_run_at"];

export function AgentTable({
  agents,
  period,
  sort,
  onSort,
}: {
  agents: AgentPerfRow[];
  period: Period;
  sort: Sort;
  onSort: (column: SortColumn) => void;
}) {
  const t = useTranslations("agentPerformance.table");
  return (
    <div style={s.wrap}>
      <table aria-label={t("label")} style={s.table}>
        <thead>
          <tr>
            <th scope="col" style={s.th}>
              {t("agent")}
            </th>
            {SORTABLE.map((column) => {
              const applied = sort.column === column;
              return (
                <th key={column} scope="col" aria-sort={applied ? sort.direction : "none"} style={s.th}>
                  <Button
                    kind="tertiary"
                    size="sm"
                    active={applied}
                    iconRight={applied ? (sort.direction === "descending" ? "ArrowDown" : "ArrowUp") : undefined}
                    onClick={() => onSort(column)}
                    style={s.sort}
                  >
                    {t(column)}
                  </Button>
                </th>
              );
            })}
            <th scope="col" style={s.th}>
              {t("view")}
            </th>
          </tr>
        </thead>
        <tbody>
          {sortAgents(agents, sort).map((agent) => (
            <Row key={agent.agent_id ?? "deleted"} agent={agent} period={period} />
          ))}
        </tbody>
      </table>
      <div style={s.estimate}>
        <CostNote />
      </div>
    </div>
  );
}

function Row({ agent, period }: { agent: AgentPerfRow; period: Period }) {
  const t = useTranslations("agentPerformance");
  const tStats = useTranslations("agents.stats");
  const format = useStatsFormat();
  const ran = agent.runs > 0;
  const none = t("table.none");
  return (
    <tr>
      <td style={{ ...s.td, ...s.name }}>{agent.agent_name ?? t("deletedAgents")}</td>
      <td className="tnum" style={s.td}>
        {agent.runs}
      </td>
      <td className="tnum" style={s.td}>
        {ran ? format.cost(agent.avg_cost_usd) : none}
        {agent.unknown_cost_runs > 0 && (
          <div style={s.note}>{tStats("unknownCost", { count: agent.unknown_cost_runs })}</div>
        )}
      </td>
      <td className="tnum" style={s.td}>
        {ran ? format.duration(agent.avg_duration_ms) : none}
      </td>
      <td className="tnum" style={s.td}>
        {ran ? format.rate(agent.accept_rate) : none}
        {agent.decisions > 0 && (
          <div style={s.note}>
            <AcceptRateNote accepted={agent.accepted} decisions={agent.decisions} />
          </div>
        )}
      </td>
      <td className="tnum" style={s.td}>
        {agent.last_run_at ? format.moment(agent.last_run_at) : none}
      </td>
      <td style={s.td}>
        {agent.agent_id && (
          <Link
            href={`/agents/${agent.agent_id}?${withPeriod(new URLSearchParams("tab=stats"), period)}`}
            aria-label={t("table.viewAgent", { name: agent.agent_name! })}
            style={s.view}
          >
            {t("table.view")}
          </Link>
        )}
      </td>
    </tr>
  );
}
