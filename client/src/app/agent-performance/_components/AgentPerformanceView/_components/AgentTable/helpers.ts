import type { AgentPerfRow } from "@devdigest/shared";
import { MIN_DECISIONS } from "@/components/agent-stats";

export type SortColumn = "runs" | "avg_cost_usd" | "avg_duration_ms" | "accept_rate" | "last_run_at";
export interface Sort {
  column: SortColumn;
  direction: "ascending" | "descending";
}

export const DEFAULT_SORT: Sort = { column: "accept_rate", direction: "descending" };

export function nextSort(sort: Sort, column: SortColumn): Sort {
  const reversed = sort.column === column && sort.direction === "descending";
  return { column, direction: reversed ? "ascending" : "descending" };
}

function highestFirst<T extends number | string>(a: T | null, b: T | null): number {
  if (a === null || b === null || a === b) return 0;
  return a > b ? -1 : 1;
}

/** 0 above 1 above 2, in both directions. */
function group(row: AgentPerfRow, column: SortColumn): number {
  if (column !== "accept_rate") return row[column] === null ? 1 : 0;
  if (row.decisions === 0) return 2;
  return row.decisions < MIN_DECISIONS ? 1 : 0;
}

export function sortAgents(rows: AgentPerfRow[], { column, direction }: Sort): AgentPerfRow[] {
  const sign = direction === "descending" ? 1 : -1;
  const byName = (a: AgentPerfRow, b: AgentPerfRow) =>
    a.agent_name!.localeCompare(b.agent_name!) || (a.agent_id! < b.agent_id! ? -1 : 1);
  const byRate = (a: AgentPerfRow, b: AgentPerfRow) =>
    highestFirst(a.accept_rate, b.accept_rate) || b.decisions - a.decisions || b.runs - a.runs || byName(a, b);

  const compare = (a: AgentPerfRow, b: AgentPerfRow) => {
    const groups = group(a, column) - group(b, column);
    if (groups !== 0) return groups;
    if (column !== "accept_rate") return sign * highestFirst(a[column], b[column]) || byName(a, b);
    return a.decisions === 0 ? byRate(a, b) : sign * byRate(a, b);
  };
  return [
    ...rows.filter((row) => row.agent_id !== null).sort(compare),
    ...rows.filter((row) => row.agent_id === null),
  ];
}
