import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import type { FastifyInstance } from 'fastify';
import type { Review, RunTrace, StructuredRequest } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { waitForPrRuns } from './helpers/runs.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { SimpleGitClient } from '../src/adapters/git/simple-git.js';
import { MockEmbedder, MockGitHubClient, MockLLMProvider, MockSecretsProvider } from '../src/adapters/mocks.js';
import { AgentDocumentsRepository } from '../src/modules/project-context/repository.js';
import { ReviewRepository } from '../src/modules/reviews/repository.js';
import { ReviewService } from '../src/modules/reviews/service.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const PLANTED = 'PLANTED-41d7aa-USED-TEXT';
const PLANTED_BIG = 'PLANTED-77e0c2-TOO-LARGE-TEXT';

const REVIEW: Review = { verdict: 'approve', summary: 'ok', score: 100, findings: [] };

const run = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, stdio: 'pipe' }).toString().trim();

const userOf = (call: { req: unknown }) =>
  (call.req as StructuredRequest<unknown>).messages.map((m) => m.content);

d('project documents in a review run', () => {
  let pg: PgFixture;
  let work: string;
  let app: FastifyInstance;
  let git: SimpleGitClient;
  let workspaceId: string;
  let attachments: AgentDocumentsRepository;
  let llm: MockLLMProvider;
  let intentLlm: MockLLMProvider;
  const serverLogs: string[] = [];
  let repoSeq = 0;
  let prSeq = 0;

  async function insertRepo(files: Record<string, string> | null) {
    const name = `repo-${repoSeq++}`;
    const dir = git.clonePathFor({ owner: 'local', name });
    if (files) {
      await mkdir(dir, { recursive: true });
      for (const [path, text] of Object.entries(files)) {
        await mkdir(dirname(join(dir, path)), { recursive: true });
        await writeFile(join(dir, path), text);
      }
      run(dir, 'init', '-q', '-b', 'main');
      run(dir, 'add', '-A');
      run(dir, '-c', 'user.email=t@example.com', '-c', 'user.name=t', 'commit', '-q', '-m', 'init');
    }
    const [row] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'local', name, fullName: `local/${name}`, clonePath: files ? dir : null })
      .returning();
    return { id: row!.id, dir };
  }

  async function insertPr(repoId: string, changed: string[] = ['src/config.ts']) {
    const [pr] = await pg.handle.db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId,
        number: ++prSeq,
        title: 'Change',
        author: 'a',
        branch: 'feat',
        base: 'main',
        headSha: 'a1b2c3d4',
        additions: changed.length,
        deletions: 0,
        filesCount: changed.length,
        status: 'needs_review',
        body: '',
      })
      .returning();
    await pg.handle.db.insert(t.prFiles).values(
      changed.map((path) => ({
        prId: pr!.id,
        path,
        additions: 1,
        deletions: 0,
        patch: '@@ -1,1 +1,2 @@\n a\n+b',
      })),
    );
    return pr!.id;
  }

  async function insertAgent(strategy: 'single-pass' | 'map-reduce' = 'single-pass') {
    const [row] = await pg.handle.db
      .insert(t.agents)
      .values({
        workspaceId,
        name: `agent-${prSeq}`,
        provider: 'openai',
        model: 'gpt-4.1',
        systemPrompt: 'review',
        repoIntel: false,
        strategy,
      })
      .returning();
    return row!;
  }

  const insertRows = (agentId: string, repoId: string, paths: string[]) =>
    pg.handle.db.insert(t.agentDocuments).values(paths.map((path, order) => ({ agentId, repoId, path, order })));

  async function review(prId: string, agent: typeof t.agents.$inferSelect) {
    const logs: unknown[] = [];
    const push = (obj: unknown, msg?: string) => void logs.push([obj, msg]);
    const log = { info: push, warn: push, error: push, debug: push };
    llm.calls.length = 0;
    intentLlm.calls.length = 0;
    const { runs } = await new ReviewService(app.container).runReview(workspaceId, prId, [agent], log);
    const runId = runs[0]!.run_id;
    const rows = await waitForPrRuns(pg.handle.db, prId, { expected: 1 });
    const trace = (await app.inject({ method: 'GET', url: `/runs/${runId}/trace` })).json() as RunTrace;
    return {
      trace,
      status: rows.find((row) => row.id === runId)!.status,
      sinks: {
        server: serverLogs.join(''),
        run: JSON.stringify(logs),
        live: JSON.stringify(app.container.runBus.buffer(runId)),
      },
      reviewCalls: llm.calls.map(userOf),
      llmCalls: llm.calls.length + intentLlm.calls.length,
    };
  }

  const warnings = (trace: RunTrace) =>
    trace.log.map((line) => line.msg).filter((msg) => msg.startsWith('warning:'));

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [seeded] = await pg.handle.db.select().from(t.repos);
    workspaceId = seeded!.workspaceId;
    work = await mkdtemp(join(tmpdir(), 'dd-document-runs-it-'));
    git = new SimpleGitClient(join(work, 'clones'));
    attachments = new AgentDocumentsRepository(pg.handle.db);
    llm = new MockLLMProvider('openai', { structured: REVIEW });
    intentLlm = new MockLLMProvider('openai', {
      structured: { category: 'fix', summary: 's', in_scope: [], out_of_scope: [], injection_suspected: false },
    });
    app = await buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test', LOG_LEVEL: 'trace' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: {
        git,
        embedder: new MockEmbedder(),
        github: new MockGitHubClient(),
        secrets: new MockSecretsProvider({}),
        llm: { openai: llm, openrouter: intentLlm },
      },
      logStream: { write: (line) => void serverLogs.push(line) },
    });
  });

  afterAll(async () => {
    await app?.close();
    await pg?.stop();
    if (work) await rm(work, { recursive: true, force: true });
  });

  it('adds the current clone versions of this repository in order and records them', async () => {
    const repo = await insertRepo({ 'docs/rules.md': 'api never imports db\n', 'specs/empty.md': '' });
    const other = await insertRepo({ 'docs/other.md': 'other repository\n' });
    const agent = await insertAgent();
    await attachments.replace(agent.id, repo.id, ['specs/empty.md', 'docs/rules.md'], []);
    await insertRows(agent.id, other.id, ['docs/other.md', 'docs/gone.md']);
    const prId = await insertPr(repo.id, ['docs/rules.md']);

    const { trace, reviewCalls } = await review(prId, agent);

    const documents = [
      { path: 'specs/empty.md', tokens: 0 },
      { path: 'docs/rules.md', tokens: 6 },
    ];
    expect(trace.documents).toEqual(documents);
    expect(trace.specs_read).toEqual(documents.map((doc) => doc.path));
    expect(trace.skipped_documents).toEqual([]);
    expect(trace.prompt_assembly.specs).toBe(
      '<untrusted source="spec-0">\npath: specs/empty.md\n\n\n</untrusted>\n\n' +
        '<untrusted source="spec-1">\npath: docs/rules.md\n\napi never imports db\n\n</untrusted>',
    );
    expect(reviewCalls).toHaveLength(1);
    expect(reviewCalls[0]![1]).toContain(`## Project context\n${trace.prompt_assembly.specs}\n\n## Diff`);
    expect(JSON.stringify(reviewCalls)).not.toContain('other repository');
  });

  it('sends no block and no document instructions without a usable attachment', async () => {
    const repo = await insertRepo({ 'docs/a.md': 'a' });
    const prIds = [await insertPr(repo.id), await insertPr(repo.id)];
    const unattached = await insertAgent();
    const unusable = await insertAgent();
    await insertRows(unusable.id, repo.id, ['docs/gone.md']);

    for (const [prId, agent] of [
      [prIds[0]!, unattached],
      [prIds[1]!, unusable],
    ] as const) {
      const { trace, status, reviewCalls } = await review(prId, agent);
      expect(status).toBe('done');
      expect(trace.prompt_assembly.specs).toBeNull();
      expect(trace.documents).toEqual([]);
      expect(trace.specs_read).toEqual([]);
      const [system, user] = reviewCalls[0]!;
      expect(system).not.toContain('PROJECT DOCUMENTS');
      expect(user).not.toContain('## Project context');
    }
  });

  it.each([
    { path: 'docs/gone.md', reason: 'not_found', text: 'not found in the repository' },
    { path: 'docs/big.md', reason: 'too_large', text: 'longer than 50,000 characters' },
    { path: 'README.md', reason: 'outside_folders', text: 'outside the search folders' },
    {
      path: 'docs/../docs/a.md',
      reason: 'link_or_outside',
      text: 'a link or a path that leads outside the repository',
    },
  ])('reviews without a $reason document and records it', async ({ path, reason, text }) => {
    const repo = await insertRepo({ 'docs/a.md': 'still here', 'docs/big.md': 'x'.repeat(50_001), 'README.md': 'r' });
    const agent = await insertAgent();
    await insertRows(agent.id, repo.id, [path, 'docs/a.md']);
    const warning = `warning: skipped attached document ${path} — ${text}`;

    const done = await review(await insertPr(repo.id), agent);

    expect(done.status).toBe('done');
    expect(done.reviewCalls[0]![1]).toContain('path: docs/a.md\n\nstill here');
    expect(done.trace.skipped_documents).toEqual([{ path, reason }]);
    expect(done.trace.specs_read).toEqual(['docs/a.md']);
    expect(warnings(done.trace)).toEqual([warning]);

    vi.spyOn(llm, 'completeStructured').mockRejectedValueOnce(new Error('provider down'));
    const failed = await review(await insertPr(repo.id), agent);

    expect(failed.status).toBe('failed');
    expect(warnings(failed.trace)).toEqual([warning]);
    expect(failed.trace.documents).toBeUndefined();
    expect(failed.trace.specs_read).toEqual([]);
  });

  it('reviews a repository without a clone and records every attachment as not cloned', async () => {
    const repo = await insertRepo(null);
    const agent = await insertAgent();
    await insertRows(agent.id, repo.id, ['docs/a.md']);

    const { trace, status } = await review(await insertPr(repo.id), agent);

    expect(status).toBe('done');
    expect(trace.skipped_documents).toEqual([{ path: 'docs/a.md', reason: 'not_cloned' }]);
    expect(warnings(trace)).toEqual([
      'warning: skipped attached document docs/a.md — the repository has no local clone',
    ]);
  });

  it('completes with a document that contains NUL, sent and recorded as U+FFFD', async () => {
    const repo = await insertRepo({ 'docs/a.md': 'a\0b' });
    const agent = await insertAgent();
    await insertRows(agent.id, repo.id, ['docs/a.md']);

    const { trace, status, reviewCalls } = await review(await insertPr(repo.id), agent);

    expect(status).toBe('done');
    expect(trace.prompt_assembly.specs).toContain('a\uFFFDb');
    expect(reviewCalls[0]![1]).toContain(trace.prompt_assembly.specs);
  });

  it('reports a trace the database refuses without quoting it', async () => {
    const repo = await insertRepo({ 'docs/a.md': 'a' });
    const { trace } = await review(await insertPr(repo.id), await insertAgent());
    const [run] = await pg.handle.db.select().from(t.agentRuns).limit(1);

    const error = await new ReviewRepository(pg.handle.db)
      .saveRunTrace(run!.id, { ...trace, raw_output: `${PLANTED}\0` })
      .then(() => null, (err: Error) => err);

    expect(error?.message).toMatch(/unicode/i);
    expect(error?.message).not.toContain(PLANTED);
  });

  it('gives every map-reduce call the texts read before the first one', async () => {
    const repo = await insertRepo({ 'docs/a.md': 'before the run' });
    const agent = await insertAgent('map-reduce');
    await attachments.replace(agent.id, repo.id, ['docs/a.md'], []);
    const answer = llm.completeStructured.bind(llm);
    const spy = vi.spyOn(llm, 'completeStructured').mockImplementation((req) => {
      writeFileSync(join(repo.dir, 'docs/a.md'), 'changed during the run');
      return answer(req);
    });

    const { reviewCalls, trace } = await review(await insertPr(repo.id, ['src/a.ts', 'src/b.ts']), agent);
    spy.mockRestore();

    expect(reviewCalls).toHaveLength(2);
    for (const [, user] of reviewCalls) {
      expect(user).toContain(`## Project context\n${trace.prompt_assembly.specs}`);
      expect(user).toContain('before the run');
    }
  });

  it('makes no extra LLM call for attached documents', async () => {
    const repo = await insertRepo({ 'docs/a.md': 'a' });
    const without = await insertAgent();
    const withDocuments = await insertAgent();
    await attachments.replace(withDocuments.id, repo.id, ['docs/a.md'], []);

    const plain = await review(await insertPr(repo.id), without);
    const attached = await review(await insertPr(repo.id), withDocuments);

    expect(plain.llmCalls).toBeGreaterThan(0);
    expect(attached.llmCalls).toBe(plain.llmCalls);
  });

  it('writes no document text to the server log, the live events or the stored log', async () => {
    const repo = await insertRepo({
      'docs/used.md': PLANTED,
      'docs/big.md': `${PLANTED_BIG}${'x'.repeat(50_000)}`,
    });
    const agent = await insertAgent();
    await insertRows(agent.id, repo.id, ['docs/used.md', 'docs/big.md']);

    const done = await review(await insertPr(repo.id), agent);
    vi.spyOn(llm, 'completeStructured').mockRejectedValueOnce(new Error('provider down'));
    const failed = await review(await insertPr(repo.id), agent);

    expect([done.status, failed.status]).toEqual(['done', 'failed']);
    expect(done.trace.prompt_assembly.specs).toContain(PLANTED);
    for (const { sinks, trace } of [done, failed]) {
      const { server, ...runSinks } = sinks;
      for (const sink of [...Object.values(runSinks), JSON.stringify(trace.log)]) {
        expect(sink).toContain('docs/big.md');
      }
      for (const sink of [server, ...Object.values(runSinks), JSON.stringify(trace.log)]) {
        expect(sink).not.toContain(PLANTED);
        expect(sink).not.toContain(PLANTED_BIG);
      }
    }
  });
});
