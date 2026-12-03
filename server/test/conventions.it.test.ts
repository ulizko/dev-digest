import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { mkdtemp, mkdir, writeFile, symlink, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq } from 'drizzle-orm';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { MockGitClient, MockGitHubClient, MockLLMProvider } from '../src/adapters/mocks.js';
import type { RepoIntel } from '../src/modules/repo-intel/types.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

if (!hasDocker) {
  // eslint-disable-next-line no-console
  console.warn('[conventions] Docker not available — skipping integration tests.');
}

const AWAIT_QUOTE = 'const user = await db.users.find(id);';
const EXPORT_QUOTE = 'export async function loadUser(id: string) {';
const A_TS = `${EXPORT_QUOTE}\n  ${AWAIT_QUOTE}\n  return user;\n}\n`;

type Candidate = { id: string; rule: string; evidence_path: string; accepted: boolean };

const grounded = (rule: string, evidence_snippet = AWAIT_QUOTE) => ({
  rule,
  evidence_path: 'src/a.ts',
  evidence_snippet,
  confidence: 0.9,
});

d('conventions API', () => {
  let pg: PgFixture;
  let root: string;
  let clone: string;
  let repoId: string;
  let workspaceId: string;
  let createdBy: string | null;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [repo] = await pg.handle.db.select().from(t.repos).where(eq(t.repos.fullName, 'acme/payments-api'));
    repoId = repo!.id;
    workspaceId = repo!.workspaceId;
    createdBy = repo!.createdBy;

    root = await mkdtemp(join(tmpdir(), 'conventions-'));
    clone = join(root, 'clone');
    await mkdir(join(clone, 'src'), { recursive: true });
    await writeFile(join(clone, 'tsconfig.json'), '{"compilerOptions":{"strict":true}}');
    await writeFile(join(clone, 'src/a.ts'), A_TS);
    await writeFile(join(clone, 'src/secret.ts'), 'export const secret = 1;\n');
    await writeFile(join(root, 'outside.ts'), 'export const outside = 1;\n');
    await symlink(join(root, 'outside.ts'), join(clone, 'src/link.ts'));
    await pg.handle.db.update(t.repos).set({ clonePath: clone }).where(eq(t.repos.id, repoId));
  });
  afterAll(async () => {
    await pg?.stop();
    if (root) await rm(root, { recursive: true, force: true });
  });
  beforeEach(async () => {
    await pg.handle.db.delete(t.conventions);
  });

  function makeApp(conventions: unknown[], samples: Record<string, string[]> = {}) {
    const llm = new MockLLMProvider('openai', { structuredBySchema: { ConventionExtraction: { conventions } } });
    const repoIntel = {
      getConventionSamples: async (id: string) => samples[id] ?? (id === repoId ? ['src/a.ts', 'src/link.ts'] : []),
    } as unknown as RepoIntel;
    const config = loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);
    const app = buildApp({
      config,
      db: pg.handle.db,
      overrides: { git: new MockGitClient(), github: new MockGitHubClient(), repoIntel, llm: { openai: llm } },
    });
    return { app, llm };
  }

  async function addRepo(name: string, opts: { clonePath?: string; workspaceId?: string } = {}) {
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({
        workspaceId: opts.workspaceId ?? workspaceId,
        owner: 'acme',
        name,
        fullName: `acme/${name}`,
        defaultBranch: 'main',
        clonePath: opts.clonePath ?? null,
        createdBy,
      })
      .returning();
    return repo!.id;
  }

  it('keeps only candidates grounded in the sampled files', async () => {
    const { app, llm } = makeApp([
      grounded('Use async/await'),
      grounded('Invented rule', 'const x = db.query();'),
      { ...grounded('Unsampled file'), evidence_path: 'src/secret.ts', evidence_snippet: 'export const secret = 1;' },
      { ...grounded('Escape'), evidence_path: '../outside.ts', evidence_snippet: 'export const outside = 1;' },
    ]);
    const res = await (await app).inject({ method: 'POST', url: `/repos/${repoId}/conventions/extract` });
    expect(res.statusCode).toBe(200);
    const list = res.json() as Candidate[];
    expect(list.map((c) => [c.rule, c.evidence_path, c.accepted])).toEqual([['Use async/await', 'src/a.ts', false]]);

    const got = await (await app).inject({ method: 'GET', url: `/repos/${repoId}/conventions` });
    expect(got.json()).toEqual(list);

    const call = llm.calls.find((c) => c.method === 'completeStructured')!;
    const prompt = (call.req as { messages: { content: string }[] }).messages[1]!.content;
    expect(prompt).toContain('path: tsconfig.json');
    expect(prompt).toContain('path: src/a.ts');
    expect(prompt).not.toContain('outside');
  });

  it('re-scan keeps accepted rules and replaces pending ones', async () => {
    const first = makeApp([grounded('Use async/await'), grounded('Pending rule', EXPORT_QUOTE)]);
    const [accepted] = (
      await (await first.app).inject({ method: 'POST', url: `/repos/${repoId}/conventions/extract` })
    ).json() as Candidate[];
    await pg.handle.db
      .update(t.conventions)
      .set({ accepted: true, rule: 'Edited rule' })
      .where(eq(t.conventions.id, accepted!.id));

    const second = makeApp([grounded(' edited RULE '), grounded('Prefer named exports', EXPORT_QUOTE)]);
    const res = await (await second.app).inject({ method: 'POST', url: `/repos/${repoId}/conventions/extract` });
    expect((res.json() as Candidate[]).map((c) => [c.rule, c.accepted])).toEqual([
      ['Edited rule', true],
      ['Prefer named exports', false],
    ]);
  });

  it('rejects a repo that is not cloned yet', async () => {
    const id = await addRepo('not-cloned');
    const res = await (await makeApp([]).app).inject({ method: 'POST', url: `/repos/${id}/conventions/extract` });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.message).toBe('Repository is not cloned yet');
  });

  it('rejects a repo with nothing to sample', async () => {
    const empty = join(root, 'empty');
    await mkdir(empty, { recursive: true });
    const id = await addRepo('empty', { clonePath: empty });
    const res = await (await makeApp([]).app).inject({ method: 'POST', url: `/repos/${id}/conventions/extract` });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.message).toBe('Nothing to sample — index the repo first');
  });

  it("returns 404 for another workspace's repo", async () => {
    const [ws] = await pg.handle.db.insert(t.workspaces).values({ name: `other-${Math.random()}` }).returning();
    const id = await addRepo('foreign', { clonePath: clone, workspaceId: ws!.id });
    const { app } = makeApp([grounded('Use async/await')]);
    expect((await (await app).inject({ method: 'POST', url: `/repos/${id}/conventions/extract` })).statusCode).toBe(404);
    expect((await (await app).inject({ method: 'GET', url: `/repos/${id}/conventions` })).statusCode).toBe(404);
  });
});
