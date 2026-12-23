import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from 'vitest';
import { execFileSync } from 'node:child_process';
import { mkdtemp, rm, mkdir, writeFile } from 'node:fs/promises';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import { OpenRouterProvider } from '@devdigest/reviewer-core';
import { PrBriefResponse, type LLMProvider, type StructuredResult } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { SimpleGitClient } from '../src/adapters/git/simple-git.js';
import { MockGitHubClient, MockLLMProvider, MockSecretsProvider } from '../src/adapters/mocks.js';
import { ExternalServiceError, InvalidModelAnswerError } from '../src/platform/errors.js';
import { AgentDocumentsRepository } from '../src/modules/project-context/repository.js';
import { BriefRepository } from '../src/modules/brief/repository.js';
import type { BlastResult, IndexState, RepoIntel } from '../src/modules/repo-intel/types.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const PATCH = '@@ -1 +1,2 @@\n a\n+b';
const answer = (summary: string, extra: object = {}) => ({
  summary,
  risks: [{ kind: 'bug', title: 't', explanation: 'e', severity: 'high', file_refs: ['src/a.ts'] }],
  review_focus: [{ file: 'src/a.ts', line: 1, reason: 'start here' }],
  ...extra,
});
const completion = (content: string, usage?: object) => ({
  id: 'x',
  object: 'chat.completion',
  created: 0,
  model: 'm',
  choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content } }],
  ...(usage ? { usage } : {}),
});
const USAGE = { prompt_tokens: 100, completion_tokens: 20, total_tokens: 120 };

const blastResult: BlastResult = { changedSymbols: [], callers: [], impactedEndpoints: [], degraded: false };

d('brief routes (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;
  let work: string;
  let git: SimpleGitClient;
  let repoId: string;
  let server: Server;
  let provider: OpenRouterProvider;
  let app: FastifyInstance;
  let blast: () => Promise<BlastResult> = async () => blastResult;
  let seq = 0;

  /** What the local provider endpoint answers, and what it was asked. */
  let reply: { status: number; body: unknown } = { status: 200, body: {} };
  let requests: { model: string; messages: { content: string }[] }[] = [];
  const logs: string[] = [];

  const respond = (content: unknown, usage: object | undefined = USAGE) => {
    reply = {
      status: 200,
      body: completion(typeof content === 'string' ? content : JSON.stringify(content), usage),
    };
  };
  const records = () =>
    logs.map((line) => JSON.parse(line) as Record<string, unknown>).filter((r) => r.msg === 'brief model call');

  async function makeApp(llm: LLMProvider | null = provider, nodeEnv = 'test') {
    return buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: nodeEnv, LOG_LEVEL: 'trace' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: {
        git,
        github: new MockGitHubClient({ detail: { head_sha: 'head2' } }),
        secrets: new MockSecretsProvider({}),
        repoIntel: {
          getBlastRadius: () => blast(),
          getIndexState: async () => ({ lastIndexedSha: 'idx' }) as IndexState,
        } as unknown as RepoIntel,
        ...(llm ? { llm: { openai: llm, openrouter: llm } } : {}),
      },
      logStream: { write: (line) => void logs.push(line) },
    });
  }

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;

    server = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        requests.push(JSON.parse(body));
        res.writeHead(reply.status, { 'content-type': 'application/json' });
        res.end(JSON.stringify(reply.body));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    provider = new OpenRouterProvider('key', {
      baseURL: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
      estimateCost: (_model, tokensIn, tokensOut) => (tokensIn + tokensOut) / 1000,
    });

    work = await mkdtemp(join(tmpdir(), 'dd-brief-api-'));
    git = new SimpleGitClient(join(work, 'clones'));
    const dir = git.clonePathFor({ owner: 'local', name: 'brief-api' });
    await mkdir(join(dir, 'docs'), { recursive: true });
    await writeFile(join(dir, 'docs/a.md'), 'PLANTED-DOCUMENT');
    const run = (...args: string[]) => execFileSync('git', args, { cwd: dir, stdio: 'pipe' });
    run('init', '-q', '-b', 'main');
    run('add', '-A');
    run('-c', 'user.email=t@example.com', '-c', 'user.name=t', 'commit', '-q', '-m', 'init');
    const [repo] = await pg.handle.db
      .insert(t.repos)
      .values({ workspaceId, owner: 'local', name: 'brief-api', fullName: 'local/brief-api', clonePath: dir })
      .returning();
    repoId = repo!.id;
    app = await makeApp();
  });

  afterAll(async () => {
    await app?.close();
    await new Promise((resolve) => server?.close(resolve));
    await pg?.stop();
    if (work) await rm(work, { recursive: true, force: true });
  });

  beforeEach(() => {
    requests = [];
    logs.length = 0;
    blast = async () => blastResult;
    respond(answer('First summary'));
  });

  async function insertPr(over: Partial<typeof t.pullRequests.$inferInsert> = {}) {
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
        body: 'PLANTED-DESCRIPTION',
        ...over,
      })
      .returning();
    await pg.handle.db
      .insert(t.prFiles)
      .values({ prId: pr!.id, path: 'src/a.ts', additions: 1, deletions: 0, patch: PATCH });
    return pr!.id;
  }

  const read = async (prId: string, on = app) => {
    const res = await on.inject({ method: 'GET', url: `/pulls/${prId}/brief` });
    expect(res.statusCode).toBe(200);
    return PrBriefResponse.parse(res.json());
  };
  const generate = (prId: string, on = app) => on.inject({ method: 'POST', url: `/pulls/${prId}/brief` });
  const generated = async (prId: string, on = app) => {
    const res = await generate(prId, on);
    expect(res.statusCode, res.body).toBe(200);
    return PrBriefResponse.parse(res.json());
  };
  const stored = async (prId: string) =>
    (await pg.handle.db.select().from(t.prBrief).where(eq(t.prBrief.prId, prId)))[0]?.json;

  it('AC-2, AC-22, AC-23: generates, reads without a model call, replaces on refresh', async () => {
    const prId = await insertPr();
    expect(await read(prId)).toEqual({ brief: null, outdated: false });

    const first = await generated(prId);
    expect(first).toMatchObject({
      outdated: false,
      brief: {
        summary: 'First summary',
        head_sha: 'head1',
        model: 'gpt-4.1',
        review_focus: [{ file: 'src/a.ts', line: 2, reason: 'start here' }],
      },
    });
    expect(await read(prId)).toEqual(first);
    expect(requests).toHaveLength(1);

    respond(answer('Second summary'));
    await generated(prId);
    expect((await read(prId)).brief!.summary).toBe('Second summary');
    expect(await pg.handle.db.select().from(t.prBrief).where(eq(t.prBrief.prId, prId))).toHaveLength(1);
  });

  it('AC-25: is outdated once the PR page has stored a new commit', async () => {
    const prId = await insertPr();
    await generated(prId);
    expect((await app.inject({ method: 'GET', url: `/pulls/${prId}` })).statusCode).toBe(200);
    expect(await read(prId)).toMatchObject({ outdated: true, brief: { head_sha: 'head1' } });
  });

  it('AC-26: keeps the earlier commit when a new head is stored during the generation', async () => {
    const prId = await insertPr();
    blast = async () => {
      await pg.handle.db.update(t.pullRequests).set({ headSha: 'head2' }).where(eq(t.pullRequests.id, prId));
      return blastResult;
    };
    expect(await generated(prId)).toMatchObject({ outdated: true, brief: { head_sha: 'head1' } });
  });

  it('AC-35: uses the Risk Brief model setting', async () => {
    const prId = await insertPr();
    await generated(prId);
    const put = (provider: 'openai' | 'openrouter', model: string) =>
      app.inject({
        method: 'PUT',
        url: '/settings',
        payload: { feature_models: { risk_brief: { provider, model } } },
      });
    expect((await put('openrouter', 'custom/brief-model')).statusCode).toBe(200);
    await generated(prId);
    await put('openai', 'gpt-4.1');
    expect(requests.map((r) => r.model)).toEqual(['gpt-4.1', 'custom/brief-model']);
  });

  it.each([
    ['no usage at all', undefined, { cost_usd: null, tokens_in: null, tokens_out: null }],
    ['a reported cost without counts', { cost: 0.5 }, { cost_usd: 0.5, tokens_in: null, tokens_out: null }],
    ['a reported cost of 0', { ...USAGE, cost: 0 }, { cost_usd: 0, tokens_in: 100, tokens_out: 20 }],
    ['counts only', USAGE, { cost_usd: 0.12, tokens_in: 100, tokens_out: 20 }],
  ])('AC-34, AC-51: makes one call and keeps what is known with %s', async (_, usage, expected) => {
    const prId = await insertPr();
    reply.body = completion(JSON.stringify(answer('s')), usage);
    expect((await generated(prId)).brief).toMatchObject(expected);
    expect(requests).toHaveLength(1);
  });

  it.each([
    ['an answer that is not JSON', () => respond('PLANTED-ANSWER'), 'brief_invalid_answer'],
    ['an empty summary', () => respond(answer('  ')), 'brief_invalid_answer'],
    ['no choices', () => (reply = { status: 200, body: { error: { message: 'PLANTED-PROVIDER' } } }), 'brief_provider_unavailable'],
    ['a provider error', () => (reply = { status: 400, body: { error: { message: 'PLANTED-PROVIDER' } } }), 'brief_provider_unavailable'],
  ])('AC-29, AC-30, AC-34, AC-42: %s fails after one call and keeps the old brief', async (_, arrange, code) => {
    const prId = await insertPr();
    await generated(prId);
    const before = await stored(prId);
    requests = [];
    logs.length = 0;
    arrange();

    const res = await generate(prId);
    expect(res.json().error).toEqual({ code, message: expect.any(String) });
    expect(res.body).not.toContain('PLANTED');
    expect(requests).toHaveLength(1);
    expect(await stored(prId)).toEqual(before);
    expect(records()).toEqual([
      expect.objectContaining({ outcome: code, provider: 'openai', model: 'gpt-4.1', durationMs: expect.any(Number) }),
    ]);
    expect(logs.join('')).not.toContain('PLANTED');
  });

  it('AC-42: writes one record with usage and the dropped count for a success', async () => {
    const prId = await insertPr();
    respond(answer('s', { review_focus: [{ file: 'invented/PLANTED-PATH.ts', line: 1, reason: 'r' }] }));
    await generated(prId);
    expect(records()).toEqual([
      expect.objectContaining({
        outcome: 'success',
        tokensIn: 100,
        tokensOut: 20,
        costUsd: 0.12,
        dropped: 1,
      }),
    ]);
  });

  it.each([
    [new InvalidModelAnswerError('PLANTED-MESSAGE', { raw: 'PLANTED-RAW' }), 'brief_invalid_answer'],
    [new ExternalServiceError('PLANTED-MESSAGE', { raw: 'PLANTED-RAW' }), 'brief_provider_unavailable'],
  ])('AC-29, NFR-4: maps the error class of an adapter (%#)', async (error, code) => {
    const llm = new MockLLMProvider('openai');
    vi.spyOn(llm, 'completeStructured').mockRejectedValue(error);
    const failing = await makeApp(llm);
    const res = await generate(await insertPr(), failing);
    expect(res.json().error.code).toBe(code);
    expect(res.body + logs.join('')).not.toContain('PLANTED');
    await failing.close();
  });

  it('AC-29: answers brief_failed when the facts cannot be read, without the error text', async () => {
    blast = async () => {
      throw new ExternalServiceError('PLANTED-MESSAGE', { raw: 'PLANTED-RAW' });
    };
    const res = await generate(await insertPr());
    expect(res.json().error).toEqual({ code: 'brief_failed', message: expect.any(String) });
    expect(res.body + logs.join('')).not.toContain('PLANTED');
    expect(requests).toHaveLength(0);
  });

  it('AC-29: names a missing API key', async () => {
    const bare = await makeApp(null);
    const res = await generate(await insertPr(), bare);
    expect(res.json().error.code).toBe('brief_no_api_key');
    await bare.close();
  });

  it('AC-29, AC-30, NFR-4: reports a failed save without any input or answer text', async () => {
    const prId = await insertPr();
    const agentId = (
      await pg.handle.db
        .insert(t.agents)
        .values({ workspaceId, name: 'doc-agent', provider: 'openai', model: 'm', systemPrompt: 's' })
        .returning()
    )[0]!.id;
    await new AgentDocumentsRepository(pg.handle.db).replace(agentId, repoId, ['docs/a.md'], []);
    await pg.handle.db.insert(t.reviews).values({ workspaceId, prId, agentId, kind: 'review' });
    await generated(prId);
    const before = await stored(prId);
    await pg.handle.db.execute(
      sql.raw(`
        create function brief_fail() returns trigger language plpgsql
          as $$ begin raise exception 'PLANTED-DATABASE'; end $$;
        create trigger brief_fail before insert on pr_brief
          for each row when (new.pr_id = '${prId}'::uuid) execute function brief_fail();
      `),
    );
    respond(answer('PLANTED-SUMMARY', { review_focus: [{ file: 'PLANTED-PATH', line: 1, reason: 'r' }] }));

    const res = await generate(prId);
    expect(res.json().error.code).toBe('brief_not_saved');
    expect(requests[1]!.messages[1]!.content).toContain('PLANTED-DOCUMENT');
    expect(res.body).not.toContain('PLANTED');
    expect(logs.join('')).not.toContain('PLANTED');
    expect(logs.join('')).toContain('brief not saved');
    expect(await stored(prId)).toEqual(before);
    await pg.handle.db.execute(sql.raw('drop trigger brief_fail on pr_brief; drop function brief_fail;'));
  });

  it('AC-43: refuses a second request for the same PR without a model call', async () => {
    const prId = await insertPr();
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    blast = async () => {
      await held;
      return blastResult;
    };
    const both = [generate(prId).then((r) => r), generate(prId.toUpperCase()).then((r) => r)];
    const refused = await Promise.race(both);
    expect(refused.statusCode).toBe(409);
    expect(refused.json().error).toEqual({
      code: 'brief_in_progress',
      message: 'A brief for this PR is already being generated',
    });
    release();
    expect((await Promise.all(both)).map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(requests).toHaveLength(1);
    await generated(prId);
  });

  it('AC-27: sends the Intent of another commit and says so in the stored brief', async () => {
    const prId = await insertPr();
    await pg.handle.db.insert(t.prIntent).values({
      prId,
      intent: 'PLANTED-INTENT',
      inScope: [],
      outOfScope: [],
      headSha: 'earlier',
    });
    await generated(prId);
    expect(requests[0]!.messages.map((m) => m.content).join()).toContain('PLANTED-INTENT');
    expect((await read(prId)).brief!.notes).toEqual([
      { about: 'intent', what: 'other_commit' },
      { about: 'documents', what: 'no_review' },
    ]);
  });

  it('EC-1: generates a brief for a PR without changed files', async () => {
    const prId = await insertPr();
    await pg.handle.db.delete(t.prFiles).where(eq(t.prFiles.prId, prId));
    expect((await generated(prId)).brief).toMatchObject({ summary: 'First summary', risks: [], review_focus: [] });
  });

  it('EC-24: a restarted server accepts a PR whose generation was cut off', async () => {
    const prId = await insertPr();
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let reached!: () => void;
    const started = new Promise<void>((resolve) => (reached = resolve));
    blast = async () => {
      reached();
      await held;
      return blastResult;
    };
    const interrupted = generate(prId).then((r) => r);
    await started;
    blast = async () => blastResult;
    const restarted = await makeApp();
    try {
      await generated(prId, restarted);
    } finally {
      release();
      await interrupted;
      await restarted.close();
    }
  });

  it('AC-46: answers not found for a PR of another workspace', async () => {
    const [other] = await pg.handle.db.insert(t.workspaces).values({ name: 'other' }).returning();
    const prId = await insertPr({ workspaceId: other!.id });
    for (const res of [await generate(prId), await app.inject({ method: 'GET', url: `/pulls/${prId}/brief` })]) {
      expect(res.statusCode).toBe(404);
    }
    expect(requests).toHaveLength(0);
  });

  it('NFR-7: refuses the 11th generation in a minute without a model call', async () => {
    const limited = await makeApp(provider, 'development');
    const prId = await insertPr();
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await generate(prId, limited)).statusCode);
    expect(statuses).toEqual([...Array(10).fill(200), 429]);
    expect(requests).toHaveLength(10);
    await limited.close();
  });

  describe('NFR-2: 90 seconds', () => {
    const fake = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] });
    const until = async (done: () => boolean | Promise<boolean>) => {
      for (let i = 0; !(await done()); i++) {
        if (i > 100_000) throw new Error('never happened');
        await new Promise((resolve) => setImmediate(resolve));
      }
    };
    const result: StructuredResult<unknown> = {
      data: answer('late'),
      model: 'gpt-4.1',
      tokensIn: 1,
      tokensOut: 1,
      costUsd: 0,
      raw: '',
      attempts: 1,
    };

    it('gives up on a model that answers after the limit and never saves it', async () => {
      const llm = new MockLLMProvider('openai');
      let answerNow!: () => void;
      const spy = vi.spyOn(llm, 'completeStructured').mockImplementation(
        () => new Promise((resolve) => (answerNow = () => resolve(result as never))),
      );
      const slow = await makeApp(llm);
      const prId = await insertPr();
      fake();
      try {
        const pending = generate(prId, slow).then((r) => r);
        await until(() => spy.mock.calls.length === 1);
        await vi.advanceTimersByTimeAsync(85_000);
        expect((await pending).json().error.code).toBe('brief_timeout');
        answerNow();
      } finally {
        vi.useRealTimers();
      }
      expect(await stored(prId)).toBeUndefined();
      await slow.close();
    });

    it('ends in time when the first read of the PR hangs', async () => {
      const prId = await insertPr();
      const read = vi.spyOn(BriefRepository.prototype, 'getPull').mockImplementation(() => new Promise(() => {}));
      fake();
      try {
        const pending = generate(prId).then((r) => r);
        await until(() => read.mock.calls.length === 1);
        await vi.advanceTimersByTimeAsync(85_000);
        expect((await pending).json().error.code).toBe('brief_timeout');
      } finally {
        vi.useRealTimers();
        read.mockRestore();
      }
    });

    it('makes no call when collecting the facts used up the time', async () => {
      const prId = await insertPr();
      let reached = false;
      blast = () => {
        reached = true;
        return new Promise(() => {});
      };
      fake();
      try {
        const pending = generate(prId).then((r) => r);
        await until(() => reached);
        await vi.advanceTimersByTimeAsync(85_000);
        expect((await pending).json().error.code).toBe('brief_timeout');
      } finally {
        vi.useRealTimers();
      }
      expect(requests).toHaveLength(0);
    });

    it('rolls back a save that was still waiting when the time ran out', async () => {
      const prId = await insertPr();
      await generated(prId);
      const before = await stored(prId);
      // No HTTP here: the SDK's own timers would be faked too.
      const stubbed = await makeApp(new MockLLMProvider('openai', { structured: answer('too late') }));
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      let locked!: () => void;
      const lockTaken = new Promise<void>((resolve) => (locked = resolve));
      const holder = pg.handle.db.transaction(async (tx) => {
        await tx.select().from(t.prBrief).where(eq(t.prBrief.prId, prId)).for('update');
        locked();
        await held;
      });
      await lockTaken;
      // The driver opens connections on timers, so open them all before faking those.
      await Promise.all([1, 2, 3, 4].map(() => pg.handle.db.execute(sql`select pg_sleep(0.1)`)));
      const waiting = async () =>
        (await pg.handle.db.execute(sql`select 1 from pg_stat_activity where wait_event_type = 'Lock'`)).length > 0;

      fake();
      try {
        const pending = generate(prId, stubbed).then((r) => r);
        await until(waiting);
        await vi.advanceTimersByTimeAsync(90_000);
        expect((await pending).json().error.code).toBe('brief_timeout');
        release();
        await holder;
        // Queues behind the waiting save, so it returns once that one has ended.
        await pg.handle.db.transaction((tx) =>
          tx.select().from(t.prBrief).where(eq(t.prBrief.prId, prId)).for('update'),
        );
      } finally {
        vi.useRealTimers();
      }
      expect(await stored(prId)).toEqual(before);
      await stubbed.close();
    });
  });
});
