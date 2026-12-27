import type {
  Agent,
  AgentPerf,
  AgentPerfRow,
  AgentStats,
  AgentVersion,
  CiFailOn,
  Provider,
  ReviewStrategy,
} from '@devdigest/shared';
import { AgentVersionConfig } from '@devdigest/shared';
import type {
  AgentRow,
  AgentVersionRow,
  DecisionTotals,
  PerformanceRows,
  RunTotals,
  StatsPeriod,
} from './repository.js';

/**
 * Pure helpers for the agents module — DB row ⇄ DTO mapping and the
 * config-version-bump rule. No I/O; behaviour-identical to the previous inline
 * implementations.
 */

/** Map a persisted agent row to the public `Agent` DTO. */
export function toAgentDto(row: AgentRow): Agent {
  return {
    id: row.id,
    name: row.name,
    description: row.description,
    provider: row.provider as Provider,
    model: row.model,
    system_prompt: row.systemPrompt,
    output_schema: row.outputSchema ?? null,
    enabled: row.enabled,
    version: row.version,
    strategy: row.strategy as ReviewStrategy,
    ci_fail_on: row.ciFailOn as CiFailOn,
    repo_intel: row.repoIntel,
  };
}

/**
 * Map a persisted `agent_versions` row to the public `AgentVersion` DTO. The
 * stored `config_json` is untyped jsonb (a snapshot from an older config shape
 * could drift), so it is parsed through `AgentVersionConfig` — a malformed
 * snapshot throws here rather than leaking an unvalidated blob to the client.
 */
export function toAgentVersionDto(row: AgentVersionRow): AgentVersion {
  return {
    agent_id: row.agentId,
    version: row.version,
    config: AgentVersionConfig.parse(row.configJson),
    created_at: row.createdAt.toISOString(),
  };
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** A validated stats query: a named period, both ends of a custom range, or nothing. */
export interface StatsQuery {
  period?: '1d' | '30d';
  from?: string;
  to?: string;
}

/** Named periods end at `now`; without a period the last 30 days apply. */
export function resolveStatsPeriod(query: StatsQuery, now: Date): StatsPeriod {
  if (query.from && query.to) return { from: new Date(query.from), to: new Date(query.to) };
  const days = query.period === '1d' ? 1 : 30;
  return { from: new Date(now.getTime() - days * DAY_MS), to: now };
}

/** An average or rate over nothing has no value, never 0. */
const ratio = (sum: number | null, n: number) => (sum === null || n === 0 ? null : sum / n);

function toNumbers(row: RunTotals & DecisionTotals) {
  return {
    runs: row.runs,
    excluded_runs: row.excludedRuns,
    unknown_cost_runs: row.runs - row.knownCostRuns,
    total_cost_usd: row.costUsd,
    avg_cost_usd: ratio(row.costUsd, row.knownCostRuns),
    avg_duration_ms: ratio(row.durationMs, row.knownDurationRuns),
    accepted: row.accepted,
    decisions: row.decisions,
    accept_rate: ratio(row.accepted, row.decisions),
    last_run_at: row.lastRunAt?.toISOString() ?? null,
  };
}

const toBounds = (period: StatsPeriod) => ({
  period_start: period.from.toISOString(),
  period_end: period.to.toISOString(),
});

export function toAgentStats(
  agentId: string,
  period: StatsPeriod,
  row: RunTotals & DecisionTotals,
): AgentStats {
  return { agent_id: agentId, ...toBounds(period), ...toNumbers(row) };
}

/** Unknown plus known is the known part; only unknowns stay unknown. */
const addKnown = (a: number | null, b: number | null) => (a === null ? b : a + (b ?? 0));

function sumRuns(rows: RunTotals[]): RunTotals {
  return rows.reduce<RunTotals>(
    (sum, row) => ({
      runs: sum.runs + row.runs,
      excludedRuns: sum.excludedRuns + row.excludedRuns,
      knownCostRuns: sum.knownCostRuns + row.knownCostRuns,
      costUsd: addKnown(sum.costUsd, row.costUsd),
      knownDurationRuns: sum.knownDurationRuns + row.knownDurationRuns,
      durationMs: addKnown(sum.durationMs, row.durationMs),
      lastRunAt: !sum.lastRunAt || (row.lastRunAt && row.lastRunAt > sum.lastRunAt) ? row.lastRunAt : sum.lastRunAt,
    }),
    { runs: 0, excludedRuns: 0, knownCostRuns: 0, costUsd: null, knownDurationRuns: 0, durationMs: null, lastRunAt: null },
  );
}

const sumDecisions = (rows: DecisionTotals[]): DecisionTotals => ({
  accepted: rows.reduce((sum, row) => sum + row.accepted, 0),
  decisions: rows.reduce((sum, row) => sum + row.decisions, 0),
});

export function toAgentPerf(period: StatsPeriod, { agents, runs, decisions }: PerformanceRows): AgentPerf {
  const toRow = (id: string | null, name: string | null): AgentPerfRow => {
    const { excluded_runs: _, ...numbers } = toNumbers({
      ...sumRuns(runs.filter((row) => row.agentId === id)),
      ...sumDecisions(decisions.filter((row) => row.agentId === id)),
    });
    return { agent_id: id, agent_name: name, ...numbers };
  };
  const deleted = toRow(null, null);
  const { avg_cost_usd: _c, avg_duration_ms: _d, last_run_at: _l, ...totals } = toNumbers({
    ...sumRuns(runs),
    ...sumDecisions(decisions),
  });
  const counted = runs.filter((row) => row.runs > 0);
  return {
    ...toBounds(period),
    totals,
    agents: [...agents.map((agent) => toRow(agent.id, agent.name)), ...(deleted.runs > 0 ? [deleted] : [])],
    cost_by_model: [...new Set(counted.map((row) => row.model))].map((model) => ({
      model,
      total_cost_usd: sumRuns(counted.filter((row) => row.model === model)).costUsd,
    })),
  };
}

/** Fields whose change bumps the agent's config version (anything but `enabled`). */
export interface ConfigChangePatch {
  name?: string;
  description?: string;
  provider?: Provider;
  model?: string;
  systemPrompt?: string;
  outputSchema?: unknown;
  strategy?: ReviewStrategy;
  ciFailOn?: CiFailOn;
  repoIntel?: boolean;
}

/**
 * True when a patch changes config (vs. just toggling `enabled`) relative to the
 * existing row — a config change bumps the version and snapshots agent_versions.
 */
export function isConfigChange(
  existing: Pick<
    AgentRow,
    | 'name'
    | 'description'
    | 'provider'
    | 'model'
    | 'systemPrompt'
    | 'strategy'
    | 'ciFailOn'
    | 'repoIntel'
  >,
  patch: ConfigChangePatch,
): boolean {
  return (
    (patch.name !== undefined && patch.name !== existing.name) ||
    (patch.description !== undefined && patch.description !== existing.description) ||
    (patch.provider !== undefined && patch.provider !== existing.provider) ||
    (patch.model !== undefined && patch.model !== existing.model) ||
    (patch.systemPrompt !== undefined && patch.systemPrompt !== existing.systemPrompt) ||
    (patch.strategy !== undefined && patch.strategy !== existing.strategy) ||
    (patch.ciFailOn !== undefined && patch.ciFailOn !== existing.ciFailOn) ||
    (patch.repoIntel !== undefined && patch.repoIntel !== existing.repoIntel) ||
    patch.outputSchema !== undefined
  );
}
