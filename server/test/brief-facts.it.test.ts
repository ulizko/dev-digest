import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { eq } from 'drizzle-orm';
import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { SimpleGitClient } from '../src/adapters/git/simple-git.js';
import { MockGitHubClient } from '../src/adapters/mocks.js';
import { AgentDocumentsRepository } from '../src/modules/project-context/repository.js';
import { BriefService } from '../src/modules/brief/service.js';
import { buildBriefMessages } from '../src/modules/brief/prompt.js';
import type { BlastResult, IndexState, RepoIntel } from '../src/modules/repo-intel/types.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const complete: BlastResult = { changedSymbols: [], callers: [], impactedEndpoints: [], degraded: false };
const withCaller: BlastResult = {
  ...complete,
  changedSymbols: [{ file: 'src/a.ts', name: 'rateLimit', kind: 'function' }],
  callers: [
    { file: 'src/caller.ts', symbol: 'CALLER_NAME', viaSymbol: 'rateLimit', declFile: 'src/a.ts', line: 45, rank: 1 },
  ],
  factsByFile: { 'src/caller.ts': { endpoints: ['GET /planted-endpoint'], crons: ['planted-cron'] } },
};

const git = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, stdio: 'pipe' });
const log = { info() {}, warn() {}, error() {}, debug() {} } as unknown as FastifyBaseLogger;

d('brief facts (Testcontainers pg)', () => {
  let pg: PgFixture;
  let app: FastifyInstance;
  let work: string;
  let clones: SimpleGitClient;
  let service: BriefService;
  let workspaceId: string;
  let blast: BlastResult = complete;
  let seq = 0;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [repo] = await pg.handle.db.select().from(t.repos);
    workspaceId = repo!.workspaceId;
    work = await mkdtemp(join(tmpdir(), 'dd-brief-facts-'));
    clones = new SimpleGitClient(join(work, 'clones'));
    const repoIntel = {
      getBlastRadius: async () => blast,
      getIndexState: async () => ({ lastIndexedSha: 'idx' }) as IndexState,
    } as unknown as RepoIntel;
    app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: { git: clones, github: new MockGitHubClient(), repoIntel },
    });
    service = new BriefService(app.container);
  });
  afterAll(async () => {
    await app?.close();
    await pg?.stop();
    if (work) await rm(work, { recursive: true, force: true });
  });

  async function insertRepo(files: Record<string, string> | null) {
    const name = `brief-${seq++}`;
    const dir = clones.clonePathFor({ owner: 'local', name });
    if (files) {
      await mkdir(dir, { recursive: true });
      for (const [path, text] of Object.entries(files)) {
        await mkdir(dirname(join(dir, path)), { recursive: true });
        await writeFile(join(dir, path), text);
      }
      git(dir, 'init', '-q', '-b', 'main');
      git(dir, 'add', '-A');
      git(dir, '-c', 'user.email=t@example.com', '-c', 'user.name=t', 'commit', '-q', '-m', 'init');
    }
    const [row] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'local', name, fullName: `local/${name}`, clonePath: files ? dir : null })
      .returning();
    return row!.id;
  }

  const file = (prId: string, path: string, patch = '@@ -1 +1,2 @@\n a\n+PLANTED-HUNK') => ({
    prId,
    path,
    additions: 1,
    deletions: 0,
    patch,
  });

  async function insertPr(repoId: string, over: Partial<typeof t.pullRequests.$inferInsert> = {}) {
    const [pr] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId,
        number: ++seq,
        title: 'Change',
        author: 'a',
        branch: 'feat',
        base: 'main',
        headSha: 'head1',
        filesHeadSha: 'head1',
        status: 'open',
        body: 'Body',
        ...over,
      })
      .returning();
    await pg.handle.db.insert(t.prFiles).values(file(pr!.id, 'src/a.ts'));
    return pr!.id;
  }

  async function insertAgent(name: string, repoId: string, documents: string[] = []) {
    const [agent] = await pg.handle.db
      .insert(t.agents)
      .values({ workspaceId, name, provider: 'openai', model: 'm', systemPrompt: 's' })
      .returning();
    if (documents.length > 0) {
      await new AgentDocumentsRepository(pg.handle.db).replace(agent!.id, repoId, documents, []);
    }
    return agent!.id;
  }

  const insertReview = (prId: string, agentId: string) =>
    pg.handle.db.insert(t.reviews).values({ workspaceId, prId, agentId, kind: 'review', summary: 's' });

  const insertIntent = (prId: string, headSha: string) =>
    pg.handle.db.insert(t.prIntent).values({
      prId,
      intent: 'Stored intent',
      inScope: [],
      outOfScope: [],
      category: 'feat',
      confidence: 'high',
      sources: [],
      warnings: [],
      headSha,
    });

  const collect = (prId: string) => service.collect(workspaceId, prId, log);
  const notesAbout = async (prId: string, about: string) =>
    (await collect(prId)).notes.filter((n) => n.about === about);

  it('AC-26: keeps the old complete file set while a refresh is not committed', async () => {
    const prId = await insertPr(await insertRepo(null));
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let written!: () => void;
    const replaced = new Promise<void>((resolve) => (written = resolve));
    const refresh = pg.handle.db.transaction(async (tx) => {
      await tx.delete(t.prFiles).where(eq(t.prFiles.prId, prId));
      await tx.insert(t.prFiles).values(file(prId, 'src/new.ts'));
      await tx.update(t.pullRequests).set({ headSha: 'head2', filesHeadSha: 'head2' }).where(eq(t.pullRequests.id, prId));
      written();
      await held;
    });
    await replaced;
    const during = await collect(prId);
    release();
    await refresh;

    expect([during.headSha, during.facts.files.map((f) => f.path)]).toEqual(['head1', ['src/a.ts']]);
    const after = await collect(prId);
    expect([after.headSha, after.facts.files.map((f) => f.path)]).toEqual(['head2', ['src/new.ts']]);
  });

  it('AC-26: takes the commit of the files, and the head only when theirs is unknown', async () => {
    const repoId = await insertRepo(null);
    const behind = await insertPr(repoId, { headSha: 'seen-by-list', filesHeadSha: 'loaded' });
    const unknown = await insertPr(repoId, { headSha: 'seen-by-list', filesHeadSha: null });
    expect((await collect(behind)).headSha).toBe('loaded');
    expect((await collect(unknown)).headSha).toBe('seen-by-list');
  });

  it('AC-27: says Intent is missing, or sends the one of another commit and says so', async () => {
    const repoId = await insertRepo(null);
    const none = await insertPr(repoId);
    expect(await notesAbout(none, 'intent')).toEqual([{ about: 'intent', what: 'missing' }]);

    const other = await insertPr(repoId);
    await insertIntent(other, 'earlier');
    const collected = await collect(other);
    expect(collected.notes).toContainEqual({ about: 'intent', what: 'other_commit' });
    expect(collected.facts.intent?.intent).toBe('Stored intent');

    const current = await insertPr(repoId);
    await insertIntent(current, 'head1');
    expect(await notesAbout(current, 'intent')).toEqual([]);
  });

  it('AC-28: tells a missing map from an incomplete one', async () => {
    const prId = await insertPr(await insertRepo(null));
    blast = { ...complete, degraded: true, reason: 'no_data' };
    expect(await notesAbout(prId, 'blast')).toEqual([{ about: 'blast', what: 'missing' }]);
    blast = { ...withCaller, degraded: true, reason: 'index_partial' };
    expect(await notesAbout(prId, 'blast')).toEqual([{ about: 'blast', what: 'incomplete' }]);
    blast = complete;
    expect(await notesAbout(prId, 'blast')).toEqual([]);
  });

  it('AC-39: says why no documents were used', async () => {
    const repoId = await insertRepo(null);
    const noReview = [{ about: 'documents', what: 'no_review' }];

    const noRun = await insertPr(repoId);
    expect(await notesAbout(noRun, 'documents')).toEqual(noReview);

    const failed = await insertPr(repoId);
    const agentId = await insertAgent('failed', repoId);
    await pg.handle.db.insert(t.agentRuns).values({ workspaceId, prId: failed, agentId, status: 'failed' });
    expect(await notesAbout(failed, 'documents')).toEqual(noReview);

    const deleted = await insertPr(repoId);
    const gone = await insertAgent('gone', repoId);
    await insertReview(deleted, gone);
    await pg.handle.db.delete(t.agents).where(eq(t.agents.id, gone));
    expect(await notesAbout(deleted, 'documents')).toEqual(noReview);

    const bare = await insertPr(repoId);
    await insertReview(bare, await insertAgent('bare', repoId));
    expect(await notesAbout(bare, 'documents')).toEqual([{ about: 'documents', what: 'none_attached' }]);
  });

  it('AC-41, AC-48: gives only the listed facts and names unusable documents', async () => {
    const repoId = await insertRepo({
      'docs/rules.md': 'USED-DOCUMENT',
      'docs/shared.md': 'SHARED-DOCUMENT',
      'docs/other.md': 'PLANTED-UNREVIEWED',
    });
    const prId = await insertPr(repoId);
    const second = await insertAgent('b-second', repoId, ['docs/shared.md', 'docs/gone.md', 'docs/rules.md']);
    const first = await insertAgent('a-first', repoId, ['docs/rules.md', 'docs/shared.md']);
    await insertAgent('c-unreviewed', repoId, ['docs/other.md']);
    await insertReview(prId, second);
    await insertReview(prId, first);
    const [review] = await insertReview(prId, first).returning();
    await pg.handle.db.insert(t.findings).values({
      reviewId: review!.id,
      file: 'src/a.ts',
      startLine: 2,
      endLine: 2,
      severity: 'CRITICAL',
      category: 'bug',
      title: 'PLANTED-FINDING',
      rationale: 'PLANTED-FINDING',
      confidence: 1,
    });
    blast = withCaller;

    const collected = await collect(prId);
    blast = complete;
    const input = buildBriefMessages(collected.facts).map((m) => m.content).join('\n');

    expect(collected.facts.documents.map((doc) => doc.path)).toEqual(['docs/rules.md', 'docs/shared.md']);
    expect(collected.notes.filter((n) => n.about === 'documents')).toEqual([
      { about: 'documents', what: 'unusable', path: 'docs/gone.md' },
    ]);
    for (const present of ['Change', 'Body', 'rateLimit', 'src/caller.ts:45', 'src/a.ts [core] +1 -0 changed lines: 2']) {
      expect(input).toContain(present);
    }
    expect(input).not.toMatch(/PLANTED|planted-|CALLER_NAME/);
  });

  it('AC-48: names the documents of a repository that is not cloned', async () => {
    const repoId = await insertRepo(null);
    const prId = await insertPr(repoId);
    await insertReview(prId, await insertAgent('uncloned', repoId, ['docs/rules.md']));
    expect(await notesAbout(prId, 'documents')).toEqual([
      { about: 'documents', what: 'unusable', path: 'docs/rules.md' },
    ]);
  });
});
