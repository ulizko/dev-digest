import { and, asc, count, desc, eq, getTableColumns, gte, inArray, lt, sql } from 'drizzle-orm';
import type { Db } from '../../db/client.js';
import * as t from '../../db/schema.js';
import type { CiFailOn, Provider, ReviewStrategy } from '@devdigest/shared';
import { DEFAULT_AGENT_DESCRIPTION, INITIAL_AGENT_VERSION } from './constants.js';
import { isConfigChange } from './helpers.js';

/**
 * A2 — agents data-access. Owns `agents`, `agent_versions`, and the
 * `agent_skills` link table (shared with A1's skills repository, but A2 owns the
 * agent side: link/reorder/list for an agent). Workspace-scoped throughout.
 */

import type { AgentRow, AgentVersionRow } from '../../db/rows.js';
export type { AgentRow, AgentVersionRow };

export interface InsertAgent {
  workspaceId: string;
  name: string;
  description?: string;
  provider: Provider;
  model: string;
  systemPrompt: string;
  outputSchema?: unknown;
  strategy?: ReviewStrategy;
  ciFailOn?: CiFailOn;
  repoIntel?: boolean;
  enabled?: boolean;
  createdBy?: string | null;
}

export interface UpdateAgent {
  name?: string;
  description?: string;
  provider?: Provider;
  model?: string;
  systemPrompt?: string;
  outputSchema?: unknown;
  strategy?: ReviewStrategy;
  ciFailOn?: CiFailOn;
  repoIntel?: boolean;
  enabled?: boolean;
}

/** A skill linked to an agent (with its order), joined from agent_skills. */
export interface LinkedSkillRow {
  skill: typeof t.skills.$inferSelect;
  order: number;
  enabled: boolean;
}

/** Start included, end not. */
export interface StatsPeriod {
  from: Date;
  to: Date;
}

/** Sums and counts over the `done` runs of a period; `excludedRuns` are the failed and cancelled ones. */
export interface RunTotals {
  runs: number;
  excludedRuns: number;
  knownCostRuns: number;
  costUsd: number | null;
  knownDurationRuns: number;
  durationMs: number | null;
  lastRunAt: Date | null;
}

/** Findings of those runs that are accepted or dismissed now. */
export interface DecisionTotals {
  accepted: number;
  decisions: number;
}

/** One stored state; a null `agentId` stands for deleted agents. */
export interface PerformanceRows {
  agents: { id: string; name: string }[];
  runs: (RunTotals & { agentId: string | null; model: string | null })[];
  decisions: (DecisionTotals & { agentId: string | null })[];
}

const r = t.agentRuns;
const done = sql`filter (where ${r.status} = 'done')`;

const RUN_TOTALS = {
  runs: sql`count(*) ${done}`.mapWith(Number).as('runs'),
  excludedRuns: sql`count(*) filter (where ${r.status} in ('failed', 'cancelled'))`.mapWith(Number).as('excluded_runs'),
  knownCostRuns: sql`count(${r.costUsd}) ${done}`.mapWith(Number).as('known_cost_runs'),
  costUsd: sql<number | null>`sum(${r.costUsd}) ${done}`.mapWith(Number).as('cost_usd'),
  knownDurationRuns: sql`count(${r.durationMs}) ${done}`.mapWith(Number).as('known_duration_runs'),
  durationMs: sql<number | null>`sum(${r.durationMs}) ${done}`.mapWith(Number).as('duration_ms'),
  lastRunAt: sql<Date | null>`max(${r.ranAt}) ${done}`.mapWith(r.ranAt).as('last_run_at'),
};

const DECISION_TOTALS = {
  accepted: count(t.findings.acceptedAt).as('accepted'),
  decisions: sql`count(coalesce(${t.findings.acceptedAt}, ${t.findings.dismissedAt}))`.mapWith(Number).as('decisions'),
};

const inPeriod = (workspaceId: string, { from, to }: StatsPeriod) =>
  and(eq(r.workspaceId, workspaceId), gte(r.ranAt, from), lt(r.ranAt, to));

export class AgentsRepository {
  constructor(private db: Db) {}

  async list(workspaceId: string): Promise<Array<AgentRow & { skillCount: number }>> {
    return this.db
      .select({ ...getTableColumns(t.agents), skillCount: count(t.skills.id) })
      .from(t.agents)
      .leftJoin(t.agentSkills, and(eq(t.agentSkills.agentId, t.agents.id), eq(t.agentSkills.enabled, true)))
      .leftJoin(
        t.skills,
        and(
          eq(t.skills.id, t.agentSkills.skillId),
          eq(t.skills.workspaceId, t.agents.workspaceId),
          eq(t.skills.enabled, true),
        ),
      )
      .where(eq(t.agents.workspaceId, workspaceId))
      .groupBy(t.agents.id);
  }

  async listEnabled(workspaceId: string): Promise<AgentRow[]> {
    return this.db
      .select()
      .from(t.agents)
      .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.enabled, true)));
  }

  async getById(workspaceId: string, id: string): Promise<AgentRow | undefined> {
    const [row] = await this.db
      .select()
      .from(t.agents)
      .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.id, id)));
    return row;
  }

  /** Delete an agent (scoped to workspace). Versions/skill-links cascade;
   *  agent_runs keep their history with agent_id set null. Returns false if
   *  no such agent existed in the workspace. */
  async deleteById(workspaceId: string, id: string): Promise<boolean> {
    const rows = await this.db
      .delete(t.agents)
      .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.id, id)))
      .returning({ id: t.agents.id });
    return rows.length > 0;
  }

  /** Insert an agent AND record version 1 in agent_versions (immutable snapshot). */
  async insert(values: InsertAgent): Promise<AgentRow> {
    const [row] = await this.db
      .insert(t.agents)
      .values({
        workspaceId: values.workspaceId,
        name: values.name,
        description: values.description ?? DEFAULT_AGENT_DESCRIPTION,
        provider: values.provider,
        model: values.model,
        systemPrompt: values.systemPrompt,
        outputSchema: (values.outputSchema as object | undefined) ?? null,
        ...(values.strategy !== undefined ? { strategy: values.strategy } : {}),
        ...(values.ciFailOn !== undefined ? { ciFailOn: values.ciFailOn } : {}),
        ...(values.repoIntel !== undefined ? { repoIntel: values.repoIntel } : {}),
        enabled: values.enabled ?? true,
        version: INITIAL_AGENT_VERSION,
        createdBy: values.createdBy ?? null,
      })
      .returning();
    await this.snapshotVersion(row!, INITIAL_AGENT_VERSION);
    return row!;
  }

  /**
   * Update an agent. Any config change bumps the version and snapshots the new
   * config into agent_versions (reproducibility for eval).
   */
  async update(
    workspaceId: string,
    id: string,
    patch: UpdateAgent,
  ): Promise<AgentRow | undefined> {
    const existing = await this.getById(workspaceId, id);
    if (!existing) return undefined;

    // A config-affecting change (anything except just toggling enabled) bumps version.
    const configChanged = isConfigChange(existing, patch);
    const nextVersion = configChanged ? existing.version + 1 : existing.version;

    const [row] = await this.db
      .update(t.agents)
      .set({
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.description !== undefined ? { description: patch.description } : {}),
        ...(patch.provider !== undefined ? { provider: patch.provider } : {}),
        ...(patch.model !== undefined ? { model: patch.model } : {}),
        ...(patch.systemPrompt !== undefined ? { systemPrompt: patch.systemPrompt } : {}),
        ...(patch.outputSchema !== undefined
          ? { outputSchema: patch.outputSchema as object }
          : {}),
        ...(patch.strategy !== undefined ? { strategy: patch.strategy } : {}),
        ...(patch.ciFailOn !== undefined ? { ciFailOn: patch.ciFailOn } : {}),
        ...(patch.repoIntel !== undefined ? { repoIntel: patch.repoIntel } : {}),
        ...(patch.enabled !== undefined ? { enabled: patch.enabled } : {}),
        ...(configChanged ? { version: nextVersion } : {}),
      })
      .where(and(eq(t.agents.workspaceId, workspaceId), eq(t.agents.id, id)))
      .returning();

    if (configChanged && row) await this.snapshotVersion(row, nextVersion);
    return row;
  }

  private async snapshotVersion(row: AgentRow, version: number): Promise<void> {
    const skills = await this.skillIdsForAgent(row.id);
    await this.db
      .insert(t.agentVersions)
      .values({
        agentId: row.id,
        version,
        configJson: {
          provider: row.provider,
          model: row.model,
          system_prompt: row.systemPrompt,
          output_schema: row.outputSchema,
          strategy: row.strategy,
          ci_fail_on: row.ciFailOn,
          repo_intel: row.repoIntel,
          skills,
        },
      })
      .onConflictDoNothing();
  }

  /** Runs and decisions are totalled apart, so findings never multiply a run's cost or duration. */
  async statsForAgent(
    workspaceId: string,
    agentId: string,
    period: StatsPeriod,
  ): Promise<RunTotals & DecisionTotals> {
    const ofAgent = and(inPeriod(workspaceId, period), eq(r.agentId, agentId));
    const runs = this.db.select(RUN_TOTALS).from(r).where(ofAgent).as('run_totals');
    const decisions = this.db
      .select(DECISION_TOTALS)
      .from(r)
      .innerJoin(t.reviews, eq(t.reviews.runId, r.id))
      .innerJoin(t.findings, eq(t.findings.reviewId, t.reviews.id))
      .where(and(ofAgent, eq(r.status, 'done')))
      .as('decision_totals');
    const [row] = await this.db.select().from(runs).crossJoin(decisions);
    return { ...row!.run_totals, ...row!.decision_totals };
  }

  /** The same totals for every agent; one snapshot, so agents and models add up to the whole. */
  async performance(workspaceId: string, period: StatsPeriod): Promise<PerformanceRows> {
    return this.db.transaction(
      async (tx) => ({
        agents: await tx
          .select({ id: t.agents.id, name: t.agents.name })
          .from(t.agents)
          .where(eq(t.agents.workspaceId, workspaceId)),
        runs: await tx
          .select({ agentId: r.agentId, model: r.model, ...RUN_TOTALS })
          .from(r)
          .where(inPeriod(workspaceId, period))
          .groupBy(r.agentId, r.model),
        decisions: await tx
          .select({ agentId: r.agentId, ...DECISION_TOTALS })
          .from(r)
          .innerJoin(t.reviews, eq(t.reviews.runId, r.id))
          .innerJoin(t.findings, eq(t.findings.reviewId, t.reviews.id))
          .where(and(inPeriod(workspaceId, period), eq(r.status, 'done')))
          .groupBy(r.agentId),
      }),
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }

  // ---- agent_versions (immutable config snapshots) ------------------------

  /** All config snapshots for an agent, newest version first. */
  async listVersions(agentId: string): Promise<AgentVersionRow[]> {
    return this.db
      .select()
      .from(t.agentVersions)
      .where(eq(t.agentVersions.agentId, agentId))
      .orderBy(desc(t.agentVersions.version));
  }

  /** A single config snapshot, or undefined if that version was never recorded. */
  async getVersion(agentId: string, version: number): Promise<AgentVersionRow | undefined> {
    const [row] = await this.db
      .select()
      .from(t.agentVersions)
      .where(and(eq(t.agentVersions.agentId, agentId), eq(t.agentVersions.version, version)));
    return row;
  }

  // ---- agent_skills link table (A2 owns the agent side) -------------------

  /** Same-workspace skills linked to an agent, in `order` ascending. */
  async linkedSkills(agentId: string): Promise<LinkedSkillRow[]> {
    return this.db
      .select({ skill: t.skills, order: t.agentSkills.order, enabled: t.agentSkills.enabled })
      .from(t.agentSkills)
      .innerJoin(t.agents, eq(t.agents.id, t.agentSkills.agentId))
      .innerJoin(
        t.skills,
        and(eq(t.agentSkills.skillId, t.skills.id), eq(t.skills.workspaceId, t.agents.workspaceId)),
      )
      .where(eq(t.agentSkills.agentId, agentId))
      .orderBy(asc(t.agentSkills.order), asc(t.skills.id));
  }

  async skillIdsForAgent(agentId: string): Promise<string[]> {
    const links = await this.linkedSkills(agentId);
    return links.map((l) => l.skill.id);
  }

  async countWorkspaceSkills(workspaceId: string, skillIds: string[]): Promise<number> {
    if (skillIds.length === 0) return 0;
    const [row] = await this.db
      .select({ n: count() })
      .from(t.skills)
      .where(and(eq(t.skills.workspaceId, workspaceId), inArray(t.skills.id, skillIds)));
    return row?.n ?? 0;
  }

  /**
   * Replace the agent's links with `links`, order = index. The agent row lock
   * serializes concurrent saves so delete + insert never collide on the PK.
   */
  async setSkills(agentId: string, links: { skillId: string; enabled: boolean }[]): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.select({ id: t.agents.id }).from(t.agents).where(eq(t.agents.id, agentId)).for('update');
      await tx.delete(t.agentSkills).where(eq(t.agentSkills.agentId, agentId));
      if (links.length === 0) return;
      await tx
        .insert(t.agentSkills)
        .values(links.map((l, i) => ({ agentId, skillId: l.skillId, enabled: l.enabled, order: i })));
    });
  }
}
