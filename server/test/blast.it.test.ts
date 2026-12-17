import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { BlastRadiusResponse } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockGitClient, MockGitHubClient } from '../src/adapters/mocks.js';
import type { BlastResult, IndexState, RepoIntel } from '../src/modules/repo-intel/types.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const indexed: BlastResult = {
  changedSymbols: [{ file: 'src/middleware/ratelimit.ts', name: 'rateLimit', kind: 'function' }],
  callers: [
    {
      file: 'src/api/public/webhooks.ts',
      symbol: 'webhookHandler',
      viaSymbol: 'rateLimit',
      declFile: 'src/middleware/ratelimit.ts',
      line: 45,
      rank: 0.8,
    },
  ],
  impactedEndpoints: ['POST /api/public/webhooks'],
  factsByFile: { 'src/api/public/webhooks.ts': { endpoints: ['POST /api/public/webhooks'], crons: [] } },
  degraded: false,
};

d('GET /pulls/:id/blast', () => {
  let pg: PgFixture;
  let prId: string;
  let workspaceId: string;
  let repoId: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [repo] = await pg.handle.db.select().from(t.repos).where(eq(t.repos.fullName, 'acme/payments-api'));
    repoId = repo!.id;
    workspaceId = repo!.workspaceId;
    const [pr] = await pg.handle.db
      .select()
      .from(t.pullRequests)
      .where(and(eq(t.pullRequests.repoId, repoId), eq(t.pullRequests.number, 482)));
    prId = pr!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  function makeApp(result: BlastResult) {
    const calls: { repoId: string; files: string[] }[] = [];
    const repoIntel = {
      getBlastRadius: async (id: string, files: string[]) => {
        calls.push({ repoId: id, files });
        return result;
      },
      getIndexState: async () => ({ lastIndexedSha: 'idx123' }) as IndexState,
    } as unknown as RepoIntel;
    const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
    const app = buildApp({
      config,
      db: pg.handle.db,
      overrides: { git: new MockGitClient(), github: new MockGitHubClient(), repoIntel },
    });
    return { app, calls };
  }

  it("maps the facade result for the PR's changed files into a valid BlastRadius", async () => {
    const { app, calls } = makeApp(indexed);
    const res = await (await app).inject({ method: 'GET', url: `/pulls/${prId}/blast` });

    expect(res.statusCode).toBe(200);
    const body = BlastRadiusResponse.parse(res.json());
    expect(calls).toHaveLength(1);
    expect(calls[0]!.repoId).toBe(repoId);
    expect(calls[0]!.files).toContain('src/middleware/ratelimit.ts');
    expect(body.sha).toBe('idx123');
    expect(body.degraded).toBe(false);
    expect(body.downstream[0]).toMatchObject({
      symbol: 'rateLimit',
      callers: [{ name: 'webhookHandler', file: 'src/api/public/webhooks.ts', line: 45 }],
      endpoints_affected: ['POST /api/public/webhooks'],
    });
    expect(body.summary).toBe('1 changed symbol, 1 caller, 1 endpoint, 0 crons');
  });

  it('passes degraded and reason through, with no sha when the index was not used', async () => {
    const { app } = makeApp({ ...indexed, factsByFile: undefined, degraded: true, reason: 'no_data' });
    const res = await (await app).inject({ method: 'GET', url: `/pulls/${prId}/blast` });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ degraded: true, reason: 'no_data', sha: null });
  });

  it('keeps the sha for a partial index, whose lines still come from the index', async () => {
    const { app } = makeApp({ ...indexed, degraded: true, reason: 'index_partial' });
    const res = await (await app).inject({ method: 'GET', url: `/pulls/${prId}/blast` });

    expect(res.json()).toMatchObject({ degraded: true, reason: 'index_partial', sha: 'idx123' });
  });

  it('returns 404 for an unknown PR', async () => {
    const { app } = makeApp(indexed);
    const res = await (await app).inject({ method: 'GET', url: `/pulls/${randomUUID()}/blast` });

    expect(res.statusCode).toBe(404);
  });

  it("returns 404 for another workspace's PR", async () => {
    const [ws] = await pg.handle.db.insert(t.workspaces).values({ name: `other-${Math.random()}` }).returning();
    const [foreign] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId: ws!.id,
        repoId,
        number: 9001,
        title: 'foreign',
        author: 'x',
        branch: 'b',
        base: 'main',
        headSha: 'f00',
        status: 'needs_review',
      })
      .returning();
    const { app, calls } = makeApp(indexed);
    const res = await (await app).inject({ method: 'GET', url: `/pulls/${foreign!.id}/blast` });

    expect(res.statusCode).toBe(404);
    expect(calls).toHaveLength(0);
  });
});
