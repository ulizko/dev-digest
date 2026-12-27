import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { asc, eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { AgentStats } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockGitClient, MockGitHubClient, MockLLMProvider } from '../src/adapters/mocks.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const ago = (ms: number) => new Date(Date.now() - ms);

type Decision = 'accepted' | 'dismissed' | 'pending';
type RunValues = Partial<typeof t.agentRuns.$inferInsert>;

d('GET /agents/:id/stats', () => {
  let pg: PgFixture;
  let app: FastifyInstance;
  let workspaceId: string;
  let otherWorkspaceId: string;
  let prId: string;
  const llm = new MockLLMProvider('openai');
  const githubCalls: string[] = [];
  const github = new Proxy(new MockGitHubClient(), {
    get(target, key, receiver) {
      const value = Reflect.get(target, key, receiver);
      if (typeof value !== 'function') return value;
      return (...args: unknown[]) => {
        githubCalls.push(String(key));
        return value.apply(target, args);
      };
    },
  });

  beforeAll(async () => {
    pg = await startPg();
    const { db } = pg.handle;
    await seed(db);
    app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db,
      overrides: {
        git: new MockGitClient(),
        github,
        llm: { openai: llm, anthropic: llm, openrouter: llm },
      },
    });
    const agents = (await app.inject({ method: 'GET', url: '/agents' })).json();
    const [seeded] = await db.select().from(t.agents).where(eq(t.agents.id, agents[0].id));
    workspaceId = seeded!.workspaceId;
    const [other] = await db.insert(t.workspaces).values({ name: 'Other' }).returning();
    otherWorkspaceId = other!.id;
    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId, owner: 'stats', name: 'repo', fullName: 'stats/repo' })
      .returning();
    const [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: repo!.id,
        number: 1,
        title: 'Stats',
        author: 'a',
        branch: 'f',
        base: 'main',
        headSha: 'h',
        additions: 1,
        deletions: 0,
        filesCount: 1,
        status: 'open',
      })
      .returning();
    prId = pr!.id;
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
  });

  async function newAgent(inWorkspace = workspaceId) {
    const [row] = await pg.handle.db
      .insert(t.agents)
      .values({
        workspaceId: inWorkspace,
        name: 'Stats agent',
        description: '',
        provider: 'openai',
        model: 'gpt-4.1',
        systemPrompt: 'p',
      })
      .returning();
    return row!.id;
  }

  async function addRun(agentId: string, values: RunValues = {}) {
    const [row] = await pg.handle.db
      .insert(t.agentRuns)
      .values({ workspaceId, agentId, prId, ranAt: ago(HOUR), status: 'done', ...values })
      .returning();
    return row!.id;
  }

  async function addReview(runId: string | null, decisions: Decision[], decidedAt = new Date(), onPr = prId) {
    const [review] = await pg.handle.db
      .insert(t.reviews)
      .values({ workspaceId, prId: onPr, runId, kind: 'review' })
      .returning();
    for (let i = 0; i < decisions.length; i += 2000) {
      await pg.handle.db.insert(t.findings).values(
        decisions.slice(i, i + 2000).map((decision) => ({
          reviewId: review!.id,
          file: 'a.ts',
          startLine: 1,
          endLine: 1,
          severity: 'WARNING',
          category: 'bug',
          title: 'x',
          rationale: 'x',
          confidence: 1,
          acceptedAt: decision === 'accepted' ? decidedAt : null,
          dismissedAt: decision === 'dismissed' ? decidedAt : null,
        })),
      );
    }
  }

  const get = (agentId: string, query: Record<string, string> = {}) =>
    app.inject({ method: 'GET', url: `/agents/${agentId}/stats`, query });

  async function stats(agentId: string, query: Record<string, string> = {}) {
    const res = await get(agentId, query);
    expect(res.statusCode, res.body).toBe(200);
    return AgentStats.strict().parse(res.json());
  }

  it('counts the runs from the start of the period up to, but not at, its end (AC-1, AC-16)', async () => {
    const agentId = await newAgent();
    const from = '2026-12-01T05:00:00.000Z';
    const to = '2026-12-06T05:00:00.000Z';
    const at = (iso: string, offset = 0) => new Date(Date.parse(iso) + offset);
    for (const [ranAt, durationMs] of [
      [at(from, -1), 1],
      [at(from), 10],
      [at(from, 1), 100],
      [at(to, -1), 1000],
      [at(to), 10_000],
    ] as const) {
      await addRun(agentId, { ranAt, durationMs });
    }
    await addRun(await newAgent(), { ranAt: at(from, 5), durationMs: 5 });

    expect(await stats(agentId, { from, to })).toMatchObject({
      agent_id: agentId,
      period_start: from,
      period_end: to,
      runs: 3,
      avg_duration_ms: 370,
      last_run_at: at(to, -1).toISOString(),
    });
    expect((await stats(agentId, { from: '2026-12-01T07:00:00+02:00', to })).runs).toBe(3);
  });

  it('ends the named periods at the moment of the request, 30 days by default (AC-1)', async () => {
    const agentId = await newAgent();
    for (const ms of [23 * HOUR, 25 * HOUR, 30 * DAY - HOUR, 30 * DAY + HOUR]) {
      await addRun(agentId, { ranAt: ago(ms) });
    }
    const before = Date.now();
    const day = await stats(agentId, { period: '1d' });
    const month = await stats(agentId, { period: '30d' });
    const byDefault = await stats(agentId);
    expect([day.runs, month.runs, byDefault.runs]).toEqual([1, 3, 3]);
    for (const [s, length] of [[day, DAY], [month, 30 * DAY], [byDefault, 30 * DAY]] as const) {
      const end = Date.parse(s.period_end);
      expect(end).toBeGreaterThanOrEqual(before);
      expect(end).toBeLessThanOrEqual(Date.now());
      expect(end - Date.parse(s.period_start)).toBe(length);
    }
  });

  it('counts only done runs and reports failed and cancelled ones apart (AC-1, AC-3)', async () => {
    const agentId = await newAgent();
    const ranAt = ago(HOUR);
    await addRun(agentId, { costUsd: 1, durationMs: 100, ranAt });
    const failed = await addRun(agentId, { status: 'failed', costUsd: 50, durationMs: 9999, ranAt: ago(1000) });
    await addReview(failed, ['accepted']);
    await addRun(agentId, { status: 'cancelled' });
    await addRun(agentId, { status: 'running' });
    await addRun(agentId, { status: 'failed', ranAt: ago(31 * DAY) });
    await addRun(await newAgent(), { status: 'failed' });

    expect(await stats(agentId)).toMatchObject({
      runs: 1,
      excluded_runs: 2,
      total_cost_usd: 1,
      avg_duration_ms: 100,
      decisions: 0,
      last_run_at: ranAt.toISOString(),
    });
  });

  it('counts each run once, however many findings and reviews it has (AC-1)', async () => {
    const agentId = await newAgent();
    await addRun(agentId, { costUsd: 2, durationMs: 300 });
    const reviewed = await addRun(agentId, { costUsd: 1, durationMs: 100 });
    await addReview(reviewed, ['accepted', 'dismissed', 'pending']);
    await addReview(reviewed, ['accepted']);

    expect(await stats(agentId)).toMatchObject({
      runs: 2,
      total_cost_usd: 3,
      avg_cost_usd: 1.5,
      avg_duration_ms: 200,
      accepted: 2,
      decisions: 3,
    });
  });

  it('computes cost from known costs only, with 0 as a known cost (AC-4, AC-5)', async () => {
    const agentId = await newAgent();
    for (const costUsd of [0.3, 0, null]) await addRun(agentId, { costUsd });
    expect(await stats(agentId)).toMatchObject({
      runs: 3,
      unknown_cost_runs: 1,
      total_cost_usd: 0.3,
      avg_cost_usd: 0.15,
    });
  });

  it('leaves cost and duration without a value when no counted run has one (AC-6, AC-9)', async () => {
    const agentId = await newAgent();
    await addRun(agentId);
    expect(await stats(agentId)).toMatchObject({
      runs: 1,
      unknown_cost_runs: 1,
      total_cost_usd: null,
      avg_cost_usd: null,
      avg_duration_ms: null,
      accepted: 0,
      decisions: 0,
      accept_rate: null,
    });
  });

  it('returns zero counts and no values for a period without runs (AC-21)', async () => {
    const agentId = await newAgent();
    expect(await stats(agentId)).toMatchObject({
      runs: 0,
      excluded_runs: 0,
      unknown_cost_runs: 0,
      total_cost_usd: null,
      avg_cost_usd: null,
      avg_duration_ms: null,
      accept_rate: null,
      last_run_at: null,
    });
  });

  it('divides accepted by all decisions, whenever they were made (AC-8)', async () => {
    const agentId = await newAgent();
    const ranAt = new Date('2026-12-02T00:00:00Z');
    const runId = await addRun(agentId, { ranAt });
    await addReview(runId, ['accepted', 'accepted', 'accepted', 'dismissed', 'pending'], new Date('2026-12-04T00:00:00Z'));
    await addReview(null, ['dismissed']);
    const inPeriod = { from: '2026-12-01T00:00:00Z', to: '2026-12-03T00:00:00Z' };
    expect(await stats(agentId, inPeriod)).toMatchObject({ accepted: 3, decisions: 4, accept_rate: 0.75 });
  });

  it('drops a deleted run whole, but only the decisions of a deleted review or repository (EC-4)', async () => {
    const { db } = pg.handle;
    const agentId = await newAgent();
    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId, owner: 'stats', name: 'gone', fullName: 'stats/gone' })
      .returning();
    const [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId, repoId: repo!.id, number: 2, title: 'x', author: 'a', branch: 'f', base: 'main',
        headSha: 'h', additions: 1, deletions: 0, filesCount: 1, status: 'open',
      })
      .returning();
    const runs = [
      await addRun(agentId, { costUsd: 1 }),
      await addRun(agentId, { costUsd: 2 }),
      await addRun(agentId, { costUsd: 4, prId: pr!.id }),
    ] as const;
    await addReview(runs[0], ['accepted']);
    await addReview(runs[1], ['accepted']);
    await addReview(runs[2], ['accepted'], new Date(), pr!.id);
    expect(await stats(agentId)).toMatchObject({ runs: 3, total_cost_usd: 7, decisions: 3 });

    await db.delete(t.repos).where(eq(t.repos.id, repo!.id));
    expect(await stats(agentId)).toMatchObject({ runs: 3, total_cost_usd: 7, decisions: 2 });
    await db.delete(t.reviews).where(eq(t.reviews.runId, runs[1]));
    expect(await stats(agentId)).toMatchObject({ runs: 3, total_cost_usd: 7, decisions: 1 });
    await db.delete(t.agentRuns).where(eq(t.agentRuns.id, runs[0]));
    expect(await stats(agentId)).toMatchObject({ runs: 2, total_cost_usd: 6, decisions: 0 });
  });

  it('keeps the numbers when the agent is changed or disabled, and gives them to nobody when it is deleted (EC-8, EC-9)', async () => {
    const agentId = await newAgent();
    const otherId = await newAgent();
    await addRun(agentId, { costUsd: 1 });
    const payload = { model: 'gpt-4o', system_prompt: 'new', enabled: false };
    const changed = await app.inject({ method: 'PUT', url: `/agents/${agentId}`, payload });
    expect(changed.statusCode).toBe(200);
    expect(await stats(agentId)).toMatchObject({ runs: 1, total_cost_usd: 1 });

    expect((await app.inject({ method: 'DELETE', url: `/agents/${agentId}` })).statusCode).toBe(200);
    expect((await get(agentId)).statusCode).toBe(404);
    expect((await stats(otherId)).runs).toBe(0);
  });

  it('accepts a range in the future, without runs (EC-10)', async () => {
    const agentId = await newAgent();
    await addRun(agentId);
    const future = { from: '2126-12-01T00:00:00Z', to: '2126-12-02T00:00:00Z' };
    expect(await stats(agentId, future)).toMatchObject({ runs: 0, last_run_at: null });
  });

  it.each<[string, Record<string, string>]>([
    ['an unknown period', { period: '7d' }],
    ['only a start', { from: '2026-12-01T00:00:00Z' }],
    ['only an end', { to: '2026-12-01T00:00:00Z' }],
    ['a malformed moment', { from: 'yesterday', to: '2026-12-02T00:00:00Z' }],
    ['a moment without an offset', { from: '2026-12-01T00:00:00', to: '2026-12-02T00:00:00Z' }],
    ['an impossible day', { from: '2026-02-30T00:00:00Z', to: '2026-12-02T00:00:00Z' }],
    ['equal ends', { from: '2026-12-01T00:00:00Z', to: '2026-12-01T00:00:00Z' }],
    ['a start after the end by time', { from: '2026-12-01T00:00:00-05:00', to: '2026-12-01T01:00:00Z' }],
    ['a named period and a range', { period: '1d', from: '2026-12-01T00:00:00Z', to: '2026-12-02T00:00:00Z' }],
    ['a year the database cannot store', { from: '0000-01-01T00:00:00Z', to: '2026-12-02T00:00:00Z' }],
    ['a year past 9999 in UTC', { from: '2026-12-01T00:00:00Z', to: '9999-12-31T23:59:59-12:00' }],
  ])('rejects %s (AC-24)', async (_name, query) => {
    const res = await get(await newAgent(), query);
    expect(res.statusCode, res.body).toBe(422);
  });

  it('starts no run, model call or GitHub call (AC-25)', async () => {
    const agentId = await newAgent();
    await addRun(agentId);
    const runs = () => pg.handle.db.select().from(t.agentRuns).orderBy(asc(t.agentRuns.id));
    const before = await runs();
    llm.calls.length = 0;
    githubCalls.length = 0;
    for (const query of [{}, { period: '1d' }, { from: '2026-12-01T00:00:00Z', to: '2026-12-02T00:00:00Z' }]) {
      await stats(agentId, query as Record<string, string>);
    }
    expect(await runs()).toEqual(before);
    expect(llm.calls).toEqual([]);
    expect(githubCalls).toEqual([]);
  });

  it('answers 404 for an unknown agent and one of another workspace (AC-26)', async () => {
    for (const id of ['00000000-0000-4000-8000-000000000000', await newAgent(otherWorkspaceId)]) {
      const res = await get(id);
      expect(res.statusCode).toBe(404);
      expect(res.json().error.message).toBe('Agent not found');
    }
  });

  it('answers in 500 ms at p95 with 1,000 runs and 10,000 findings (NFR-1)', async () => {
    const agentId = await newAgent();
    const { db } = pg.handle;
    const runs = await db
      .insert(t.agentRuns)
      .values(
        Array.from({ length: 1000 }, () => ({
          workspaceId, agentId, prId, ranAt: ago(HOUR), status: 'done', costUsd: 0.01, durationMs: 10,
        })),
      )
      .returning({ id: t.agentRuns.id });
    const reviews = await db
      .insert(t.reviews)
      .values(runs.map((r) => ({ workspaceId, prId, runId: r.id, kind: 'review' as const })))
      .returning({ id: t.reviews.id });
    for (let i = 0; i < 10; i++) {
      await db.insert(t.findings).values(
        reviews.map((r) => ({
          reviewId: r.id, file: 'a.ts', startLine: 1, endLine: 1, severity: 'WARNING', category: 'bug',
          title: 'x', rationale: 'x', confidence: 1, acceptedAt: new Date(),
        })),
      );
    }
    const times: number[] = [];
    for (let i = 0; i < 20; i++) {
      const t0 = performance.now();
      expect((await stats(agentId)).decisions).toBe(10_000);
      times.push(performance.now() - t0);
    }
    const p95 = times.sort((a, b) => a - b)[18]!;
    console.info(`[agents-stats] p95 ${p95.toFixed(1)} ms`);
    expect(p95).toBeLessThanOrEqual(500);
  });
});
