import type { Agent, AgentStats, AgentVersion, CiFailOn, Provider, ReviewStrategy } from '@devdigest/shared';
import { AgentVersionConfig } from '@devdigest/shared';
import type { AgentRow, AgentStatsRow, AgentVersionRow, StatsPeriod } from './repository.js';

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

export function toAgentStats(agentId: string, period: StatsPeriod, row: AgentStatsRow): AgentStats {
  return {
    agent_id: agentId,
    period_start: period.from.toISOString(),
    period_end: period.to.toISOString(),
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
