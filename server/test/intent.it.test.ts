import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { PrIntentResponse } from '@devdigest/shared';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import * as t from '../src/db/schema.js';
import { IntentService } from '../src/modules/intent/service.js';
import { INTENT_TIMEOUT_MS } from '../src/modules/intent/constants.js';
import {
  MockGitClient,
  MockGitHubClient,
  MockLLMProvider,
  MockSecretsProvider,
  type MockGitHubOptions,
} from '../src/adapters/mocks.js';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const CLASSIFICATION = {
  category: 'feat',
  summary: 'Adds rate limiting so abusive clients cannot overload the API.',
  in_scope: ['rate limiter middleware'],
  out_of_scope: [],
  injection_suspected: false,
};

const LONG_BODY = 'This change adds rate limiting to the public endpoints so abusive clients cannot overload the API.';

d('POST/GET /pulls/:id/intent (Testcontainers pg)', () => {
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

  async function makePr(fields: { body: string | null; title?: string; branch?: string }) {
    const db = pg.handle.db;
    const name = `intent-repo-${seq++}`;
    const [repo] = await db
      .insert(t.repos)
      .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
      .returning();
    const [pr] = await db
      .insert(t.pullRequests)
      .values({
        workspaceId,
        repoId: repo!.id,
        number: 7,
        title: fields.title ?? 'Add rate limiting',
        author: 'marisa.koch',
        branch: fields.branch ?? 'feat/rl',
        base: 'main',
        headSha: 'sha-1',
        body: fields.body,
      })
      .returning();
    return pr!;
  }

  function makeApp(opts: { classification?: unknown; github?: MockGitHubOptions; withLlm?: boolean } = {}) {
    const llm = new MockLLMProvider('openai', {
      structuredBySchema: { PrIntentClassification: opts.classification ?? CLASSIFICATION },
    });
    const app = buildApp({
      config: loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv),
      db: pg.handle.db,
      overrides: {
        git: new MockGitClient(),
        secrets: new MockSecretsProvider({}),
        github: new MockGitHubClient(opts.github),
        ...(opts.withLlm === false ? {} : { llm: { openrouter: llm } }),
      },
    });
    return { app, llm };
  }

  const post = async (app: Awaited<ReturnType<typeof makeApp>['app']>, id: string) =>
    app.inject({ method: 'POST', url: `/pulls/${id}/intent` });

  it('a linked issue and a spec doc give high confidence, persisted, GET not stale', async () => {
    const pr = await makePr({ body: `${LONG_BODY} Closes #12. Plan: docs/plan.md` });
    const { app } = makeApp({
      github: {
        files: { 'docs/plan.md': '# Plan\nRate limit the API.' },
        issues: { 12: { number: 12, title: 'Abuse', body: 'Clients hammer us', state: 'open' } },
      },
    });

    const res = await post(await app, pr.id);
    expect(res.statusCode).toBe(200);
    const { intent } = PrIntentResponse.parse(res.json());
    expect(intent).toMatchObject({ category: 'feat', confidence: 'high', head_sha: 'sha-1' });
    expect(intent!.sources).toContainEqual({ kind: 'spec', ref: 'docs/plan.md', used: true, note: null });
    expect(intent!.sources).toContainEqual({ kind: 'issue', ref: '#12', used: true, note: null });
    expect(intent!.model).toBe('deepseek/deepseek-v4-flash');

    const [row] = await pg.handle.db.select().from(t.prIntent).where(eq(t.prIntent.prId, pr.id));
    expect(row).toMatchObject({ category: 'feat', confidence: 'high' });

    const got = PrIntentResponse.parse((await (await app).inject({ method: 'GET', url: `/pulls/${pr.id}/intent` })).json());
    expect(got.stale).toBe(false);

    await pg.handle.db.update(t.pullRequests).set({ headSha: 'sha-2' }).where(eq(t.pullRequests.id, pr.id));
    const stale = (await (await app).inject({ method: 'GET', url: `/pulls/${pr.id}/intent` })).json();
    expect(stale.stale).toBe(true);
  });

  it('GET before any compute returns an empty intent', async () => {
    const pr = await makePr({ body: LONG_BODY });
    const { app } = makeApp();
    const res = await (await app).inject({ method: 'GET', url: `/pulls/${pr.id}/intent` });
    expect(res.json()).toEqual({ intent: null, stale: false });
  });

  it('an empty body is low confidence with a no_description warning', async () => {
    const pr = await makePr({ body: '' });
    const { app } = makeApp();
    const { intent } = PrIntentResponse.parse((await post(await app, pr.id)).json());
    expect(intent).toMatchObject({ confidence: 'low' });
    expect(intent!.warnings).toContain('no_description');
  });

  it('invalid classifier output still returns 200 with a rule-based fallback', async () => {
    const pr = await makePr({ body: LONG_BODY, title: 'fix(api): crash on empty body' });
    const { app } = makeApp({ classification: { category: 'bogus' } });
    const res = await post(await app, pr.id);
    expect(res.statusCode).toBe(200);
    const { intent } = PrIntentResponse.parse(res.json());
    expect(intent).toMatchObject({ model: null, confidence: 'low', category: 'fix' });
    expect(intent!.warnings).toContain('classifier_invalid');
  });

  it('no OpenRouter key means classifier_unavailable, not an error', async () => {
    const pr = await makePr({ body: LONG_BODY });
    const { app } = makeApp({ withLlm: false });
    const res = await post(await app, pr.id);
    expect(res.statusCode).toBe(200);
    const { intent } = PrIntentResponse.parse(res.json());
    expect(intent).toMatchObject({ model: null, confidence: 'low' });
    expect(intent!.warnings).toContain('classifier_unavailable');
  });

  function captureLog() {
    const lines: { msg?: string; data?: Record<string, unknown> }[] = [];
    const push = (obj: unknown, msg?: string) => lines.push({ msg, data: (obj as { data?: Record<string, unknown> }).data });
    return { log: { info: push, warn: push, error: push, debug: push }, lines };
  }

  async function recompute(app: Awaited<ReturnType<typeof makeApp>['app']>, prId: string) {
    const { log, lines } = captureLog();
    const { intent } = await new IntentService(app.container).recompute(workspaceId, prId, log);
    return { intent: intent!, lines };
  }

  it('logs attempts for a classifier call and fallback data when the provider fails', async () => {
    const pr = await makePr({ body: LONG_BODY });
    const { app, llm } = makeApp();
    const ok = await recompute(await app, pr.id);
    expect(ok.lines.find((l) => l.msg?.startsWith('intent: category='))?.data).toMatchObject({
      attempts: 1,
      fallback: false,
    });

    vi.spyOn(llm, 'completeStructured').mockRejectedValueOnce(
      new Error('OpenRouter returned no choices for PrIntentClassification: upstream overloaded'),
    );
    const failed = await recompute(await app, pr.id);
    expect(failed.intent).toMatchObject({ model: null, confidence: 'low' });
    expect(failed.intent.warnings).toContain('classifier_unavailable');
    expect(failed.lines.find((l) => l.msg?.includes('rule-based fallback'))?.data).toMatchObject({
      fallback: true,
      warnings: expect.arrayContaining(['classifier_unavailable']),
    });
  });

  it('falls back when the classifier does not answer within the timeout', async () => {
    const pr = await makePr({ body: LONG_BODY });
    const { app, llm } = makeApp();
    const instance = await app;
    let called!: () => void;
    const reached = new Promise<void>((resolve) => (called = resolve));
    vi.spyOn(llm, 'completeStructured').mockImplementationOnce(() => {
      called();
      return new Promise(() => {});
    });

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const pending = recompute(instance, pr.id);
      await reached;
      await vi.advanceTimersByTimeAsync(INTENT_TIMEOUT_MS);
      vi.useRealTimers();
      const { intent, lines } = await pending;
      expect(intent).toMatchObject({ model: null, confidence: 'low' });
      expect(intent.warnings).toContain('classifier_unavailable');
      expect(lines.some((l) => l.msg?.includes('timed out'))).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('never fetches an external link and records it as not fetched', async () => {
    const pr = await makePr({ body: `${LONG_BODY} See https://example.com/spec?token=secret#x` });
    const { app } = makeApp();
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const res = await post(await app, pr.id);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();

    const { intent } = PrIntentResponse.parse(res.json());
    expect(intent!.sources).toContainEqual({
      kind: 'external_link',
      ref: 'example.com/spec',
      used: false,
      note: 'not_fetched_policy',
    });
    expect(intent!.warnings).toContain('external_links_skipped');
    expect(res.body).not.toContain('token=secret');
  });

  it('uses the workspace review_intent model setting for the classifier call', async () => {
    const pr = await makePr({ body: LONG_BODY });
    const { app, llm } = makeApp();
    const server = await app;
    const put = await server.inject({
      method: 'PUT',
      url: '/settings',
      payload: { feature_models: { review_intent: { provider: 'openrouter', model: 'custom/cheap-model' } } },
    });
    expect(put.statusCode).toBe(200);

    const res = await post(server, pr.id);
    expect(res.statusCode).toBe(200);
    const call = llm.calls.find((c) => c.method === 'completeStructured');
    expect((call!.req as { model: string }).model).toBe('custom/cheap-model');

    await pg.handle.db.delete(t.settings).where(eq(t.settings.key, 'feature_models'));
  });

  it('returns 404 for an unknown PR on GET and POST', async () => {
    const { app } = makeApp();
    const server = await app;
    expect((await server.inject({ method: 'GET', url: `/pulls/${randomUUID()}/intent` })).statusCode).toBe(404);
    expect((await post(server, randomUUID())).statusCode).toBe(404);
  });
});
