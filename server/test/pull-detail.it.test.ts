import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { eq } from 'drizzle-orm';
import type { PrDetail } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import { MockGitHubClient } from '../src/adapters/mocks.js';
import { HeadMovedError } from '../src/platform/errors.js';
import * as t from '../src/db/schema.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
const file = (path: string) => ({ path, additions: 1, deletions: 0, patch: '@@ -1 +1,2 @@\n a\n+b' });

d('GET /pulls/:id saves files with their commit (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let seq = 0;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  async function newPr() {
    const name = `detail-${seq++}`;
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    const [pr] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: repo!.id,
        number: 1,
        title: 'T',
        author: 'a',
        branch: 'b',
        base: 'main',
        headSha: 'old',
        status: 'open',
      })
      .returning();
    return pr!;
  }

  async function load(id: string, github: MockGitHubClient) {
    const app = await buildApp({ config: config(), db: pg.handle.db, overrides: { github } });
    const res = await app.inject({ method: 'GET', url: `/pulls/${id}` });
    await app.close();
    expect(res.statusCode).toBe(200);
    return res.json() as PrDetail;
  }

  const gh = (head_sha: string, ...paths: string[]) =>
    new MockGitHubClient({ detail: { head_sha, files: paths.map(file) } });

  async function stored(id: string) {
    const [pr] = await pg.handle.db.select().from(t.pullRequests).where(eq(t.pullRequests.id, id));
    const files = await pg.handle.db.select().from(t.prFiles).where(eq(t.prFiles.prId, id));
    return { head: pr!.headSha, filesHead: pr!.filesHeadSha, paths: files.map((f) => f.path).sort() };
  }

  it('moves head and files together', async () => {
    const pr = await newPr();
    await load(pr.id, gh('h1', 'a.ts'));
    expect(await stored(pr.id)).toEqual({ head: 'h1', filesHead: 'h1', paths: ['a.ts'] });
    await load(pr.id, gh('h2', 'b.ts'));
    expect(await stored(pr.id)).toEqual({ head: 'h2', filesHead: 'h2', paths: ['b.ts'] });
  });

  it('leaves no duplicate files after two parallel loads', async () => {
    const pr = await newPr();
    await load(pr.id, gh('h1', 'a.ts', 'b.ts'));
    await Promise.all([1, 2, 3, 4].map(() => load(pr.id, gh('h2', 'a.ts', 'b.ts'))));
    expect((await stored(pr.id)).paths).toEqual(['a.ts', 'b.ts']);
  });

  it('keeps the old files when the insert fails', async () => {
    const pr = await newPr();
    await load(pr.id, gh('h1', 'a.ts'));
    await load(pr.id, gh('h2', 'bad\u0000.ts'));
    expect(await stored(pr.id)).toEqual({ head: 'h1', filesHead: 'h1', paths: ['a.ts'] });
  });

  it('stores only the new head when the head keeps moving', async () => {
    const pr = await newPr();
    await load(pr.id, gh('h1', 'a.ts'));
    const moving = new MockGitHubClient();
    moving.getPullRequest = async () => {
      throw new HeadMovedError('h9');
    };
    const res = await load(pr.id, moving);
    expect(res.head_sha).toBe('h9');
    expect(res.files.map((f) => f.path)).toEqual(['a.ts']);
    expect(await stored(pr.id)).toEqual({ head: 'h9', filesHead: 'h1', paths: ['a.ts'] });
  });
});
