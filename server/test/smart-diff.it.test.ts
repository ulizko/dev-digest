import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { SmartDiffResponse } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockGitClient, MockGitHubClient, MockLLMProvider } from '../src/adapters/mocks.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

d('GET /pulls/:id/smart-diff', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let repoId: string;
  let prId: string;
  const github = new MockGitHubClient();
  const llm = new MockLLMProvider();

  async function insertPull(wsId: string, number: number) {
    const [pr] = await pg.handle.db
      .insert(t.pullRequests)
      .values({ workspaceId: wsId, repoId, number, title: 't', author: 'x', branch: 'b', base: 'main', headSha: 'abc', status: 'needs_review' })
      .returning();
    return pr!.id;
  }

  async function insertReview(kind: 'review' | 'summary', agentId: string | null, createdAt: string, lines: [string, number][]) {
    const [review] = await pg.handle.db
      .insert(t.reviews)
      .values({ workspaceId, prId, agentId, kind, createdAt: new Date(createdAt) })
      .returning();
    if (lines.length === 0) return;
    await pg.handle.db.insert(t.findings).values(
      lines.map(([file, startLine]) => ({
        reviewId: review!.id,
        file,
        startLine,
        endLine: startLine,
        severity: 'WARNING',
        category: 'bug',
        title: 'f',
        rationale: 'r',
        confidence: 0.9,
      })),
    );
  }

  function makeApp() {
    const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
    return buildApp({
      config,
      db: pg.handle.db,
      overrides: { git: new MockGitClient(), github, llm: { openai: llm, anthropic: llm } },
    });
  }

  const get = async (id: string) => (await makeApp()).inject({ method: 'GET', url: `/pulls/${id}/smart-diff` });
  const filesOf = (body: SmartDiffResponse, path: string) =>
    body.groups.flatMap((g) => g.files).find((f) => f.path === path)!;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [repo] = await pg.handle.db.select().from(t.repos).where(eq(t.repos.fullName, 'acme/payments-api'));
    repoId = repo!.id;
    workspaceId = repo!.workspaceId;
    prId = await insertPull(workspaceId, 9100);
    await pg.handle.db.insert(t.prFiles).values(
      ['src/a.ts', 'src/a.test.ts', 'pnpm-lock.yaml', 'README.md'].map((path) => ({ prId, path, additions: 2, deletions: 1 })),
    );
  });
  afterAll(async () => {
    await pg?.stop();
  });

  it('groups files by role with empty finding_lines when there are no reviews', async () => {
    const res = await get(prId);

    expect(res.statusCode).toBe(200);
    const body = SmartDiffResponse.parse(res.json());
    expect(body.groups.map((g) => g.role)).toEqual(['core', 'tests', 'docs', 'boilerplate']);
    expect(body.groups.flatMap((g) => g.files).every((f) => f.finding_lines.length === 0)).toBe(true);
    expect(body.split_suggestion).toEqual({ too_big: false, total_lines: 12, proposed_splits: [] });
  });

  it('uses the latest review of each agent and ignores summary reviews', async () => {
    const agentA = randomUUID();
    const agentB = randomUUID();
    await insertReview('review', agentA, '2026-12-01T00:00:00Z', [['src/a.ts', 3]]);
    await insertReview('review', agentA, '2026-12-02T00:00:00Z', [['src/a.ts', 7]]);
    await insertReview('review', agentB, '2026-12-01T12:00:00Z', [['src/a.ts', 2]]);
    await insertReview('summary', agentA, '2026-12-03T00:00:00Z', [['src/a.ts', 99]]);

    const body = SmartDiffResponse.parse((await get(prId)).json());

    expect(filesOf(body, 'src/a.ts').finding_lines).toEqual([2, 7]);
    expect(filesOf(body, 'README.md').finding_lines).toEqual([]);
  });

  it('makes no LLM or GitHub call', async () => {
    await get(prId);

    expect(llm.calls).toEqual([]);
    expect(github.posted).toEqual([]);
    expect(github.openedPrs).toEqual([]);
    expect(github.committed).toEqual([]);
    expect(github.createdComments).toEqual([]);
    expect(github.commitQueries).toEqual([]);
  });

  it('returns 404 for an unknown PR', async () => {
    expect((await get(randomUUID())).statusCode).toBe(404);
  });

  it("returns 404 for another workspace's PR", async () => {
    const [ws] = await pg.handle.db.insert(t.workspaces).values({ name: `other-${Math.random()}` }).returning();
    const foreignId = await insertPull(ws!.id, 9101);

    expect((await get(foreignId)).statusCode).toBe(404);
  });

  it('returns 422 for a malformed id', async () => {
    expect((await get('not-a-uuid')).statusCode).toBe(422);
  });
});
