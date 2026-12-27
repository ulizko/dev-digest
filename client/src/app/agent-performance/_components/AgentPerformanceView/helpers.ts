import type { AgentPerfRow } from "@devdigest/shared";
import type { DonutSegment } from "@devdigest/ui";

const SERIES_COLORS = 8;

/** Most counted runs, then the later last run, then the lowest id; deleted agents never win. */
export function mostActive(agents: AgentPerfRow[]): AgentPerfRow | undefined {
  return agents
    .filter((agent) => agent.agent_id !== null && agent.runs > 0)
    .sort(
      (a, b) =>
        b.runs - a.runs ||
        Date.parse(b.last_run_at!) - Date.parse(a.last_run_at!) ||
        (a.agent_id! < b.agent_id! ? -1 : 1),
    )[0];
}

/** Highest cost first, unknown last; past the validated colours every entry is neutral. */
export function toSegments(
  entries: { label: string; cost: number | null }[],
  formatCost: (usd: number | null) => string,
): DonutSegment[] {
  return [...entries]
    .sort((a, b) => (b.cost ?? -1) - (a.cost ?? -1))
    .map(({ label, cost }, i) => ({
      label,
      value: cost,
      valueLabel: formatCost(cost),
      color: i < SERIES_COLORS ? `var(--series-${i + 1})` : "var(--series-other)",
    }));
}
