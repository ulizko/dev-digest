import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { startPg, dockerAvailable, type PgFixture } from './helpers/pg.js';
import { waitForPrRuns } from './helpers/runs.js';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/platform/config.js';
import { seed } from '../src/db/seed.js';
import {
  MockLLMProvider,
  MockEmbedder,
  MockGitClient,
  MockGitHubClient,
  MockSecretsProvider,
} from '../src/adapters/mocks.js';
import { ReviewRepository } from '../src/modules/reviews/repository.js';
import { ReviewService } from '../src/modules/reviews/service.js';
import * as t from '../src/db/schema.js';
import { eq } from 'drizzle-orm';
import type { Review } from '@devdigest/shared';

const hasDocker = await dockerAvailable();
const d = hasDocker ? describe : describe.skip;

const config = () => loadConfig({ ...process.env, NODE_ENV: 'test' } as NodeJS.ProcessEnv);

/**
 * A unified diff touching src/config.ts (line 11 added) so grounding can keep a
 * finding on line 11 and drop one on line 999 / a non-existent file.
 */
const DIFF = `diff --git a/src/config.ts b/src/config.ts
--- a/src/config.ts
+++ b/src/config.ts
@@ -10,3 +10,4 @@
   port: 3000,
+  stripeKey: "sk_live_xxx",
   redisUrl: x,`;

/** A Review fixture: one valid finding (line 11), one hallucinated (line 999). */
const REVIEW_FIXTURE: Review = {
  verdict: 'request_changes',
  summary: 'Hardcoded Stripe secret introduced.',
  score: 42,
  findings: [
    {
      id: 'f-valid',
      severity: 'CRITICAL',
      category: 'security',
      title: 'Hardcoded Stripe secret key',
      file: 'src/config.ts',
      start_line: 11,
      end_line: 11,
      rationale: 'A live Stripe key is committed in source.',
      suggestion: 'Move the key to an environment variable.',
      confidence: 0.95,
      kind: 'finding',
    },
    {
      id: 'f-halluc',
      severity: 'WARNING',
      category: 'bug',
      title: 'Phantom finding on a line not in the diff',
      file: 'src/config.ts',
      start_line: 999,
      end_line: 999,
      rationale: 'This line does not exist in the diff.',
      confidence: 0.5,
      kind: 'finding',
    },
  ],
};

let repoSeq = 0;
async function setupRepoAndPr(db: PgFixture['handle']['db'], workspaceId: string) {
  const name = `payments-api-${repoSeq++}`;
  const [repo] = await db
    .insert(t.repos)
    .values({ workspaceId, owner: 'acme', name, fullName: `acme/${name}` })
    .returning();
  const [pr] = await db
    .insert(t.pullRequests)
    .values({
      workspaceId,
      repoId: repo!.id,
      number: 482,
      title: 'Add rate limiting',
      author: 'marisa.koch',
      branch: 'feat/rl',
      base: 'main',
      headSha: 'a1b2c3d4',
      additions: 1,
      deletions: 0,
      filesCount: 1,
      status: 'needs_review',
      body: 'Add rate limiting. Closes #471.',
    })
    .returning();
  // persist the patch so the reviewer can reconstruct a diff (MockGit also returns one)
  await db.insert(t.prFiles).values({
    prId: pr!.id,
    path: 'src/config.ts',
    additions: 1,
    deletions: 0,
    patch: '@@ -10,3 +10,4 @@\n   port: 3000,\n+  stripeKey: "sk_live_xxx",\n   redisUrl: x,',
  });
  return { repo: repo!, pr: pr! };
}

d('A2 reviews + agents (Testcontainers pg)', () => {
  let pg: PgFixture;
  let workspaceId: string;

  beforeAll(async () => {
    pg = await startPg();
    await seed(pg.handle.db);
    const [ws] = await pg.handle.db.select().from(t.workspaces);
    workspaceId = ws!.id;
  });
  afterAll(async () => {
    await pg?.stop();
  });

  function appWith(
    structured: unknown,
    provider: 'openai' | 'anthropic' = 'openai',
    intentLlm?: MockLLMProvider,
  ) {
    return buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: DIFF }),
        secrets: new MockSecretsProvider({}),
        github: new MockGitHubClient(),
        llm: {
          [provider]: new MockLLMProvider(provider, { structured }),
          ...(intentLlm ? { openrouter: intentLlm } : {}),
        },
      },
    });
  }

  it('agents CRUD', async () => {
    const app = await appWith(REVIEW_FIXTURE);

    const created = await app.inject({
      method: 'POST',
      url: '/agents',
      payload: {
        name: 'Test Reviewer',
        provider: 'openai',
        model: 'gpt-4.1',
        system_prompt: 'You are a reviewer.',
      },
    });
    expect(created.statusCode).toBe(201);
    const agent = created.json();
    expect(agent.version).toBe(1);

    const list = (await app.inject({ method: 'GET', url: '/agents' })).json();
    expect(list.some((a: { id: string }) => a.id === agent.id)).toBe(true);

    // a config change bumps version
    const updated = (
      await app.inject({
        method: 'PUT',
        url: `/agents/${agent.id}`,
        payload: { system_prompt: 'Updated prompt.' },
      })
    ).json();
    expect(updated.version).toBe(2);

    await app.close();
  });

  it('runs a review: map-reduce + grounding drops the hallucinated finding, keeps the valid one', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);

    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'Sec', provider: 'openai', model: 'gpt-4.1', system_prompt: 'sec' },
      })
    ).json();

    const res = await app.inject({
      method: 'POST',
      url: `/pulls/${pr.id}/review`,
      payload: { agentId: agent.id },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.runs).toHaveLength(1);

    // runReview is fire-and-forget: wait for the background run, then read the
    // persisted reviews (the POST returns runIds, not the reviews themselves).
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });
    const reviews = (
      await app.inject({ method: 'GET', url: `/pulls/${pr.id}/reviews` })
    ).json();
    expect(reviews).toHaveLength(1);

    const review = reviews[0];
    expect(review.verdict).toBe('request_changes');
    // Score is derived from the GROUNDED findings, not the model's self-reported
    // 42: grounding keeps one CRITICAL (line 11) ⇒ 100 − 35 = 65.
    expect(review.score).toBe(65);
    // grounding kept only the valid finding (line 11), dropped the line-999 one
    expect(review.findings).toHaveLength(1);
    expect(review.findings[0].file).toBe('src/config.ts');
    expect(review.findings[0].start_line).toBe(11);

    // a run_traces document was written (single doc)
    const runId = body.runs[0].run_id;
    const trace = (await app.inject({ method: 'GET', url: `/runs/${runId}/trace` })).json();
    expect(trace.config.model).toBe('gpt-4.1');
    expect(trace.stats.grounding).toBe('1/2 passed');
    expect(trace.log.length).toBeGreaterThan(0);

    // agent_runs row populated for A5 to aggregate
    const [run] = await pg.handle.db.select().from(t.agentRuns).where(eq(t.agentRuns.id, runId));
    expect(run!.status).toBe('done');
    expect(run!.findingsCount).toBe(1);
    expect(run!.grounding).toBe('1/2 passed');

    expect(run!.costUsd).toBeGreaterThan(0);
    expect(trace.stats.cost_usd).toBe(run!.costUsd);
    expect(trace.log.some((l: { msg: string }) => l.msg.startsWith('cost $'))).toBe(true);
    const runs = (await app.inject({ method: 'GET', url: `/pulls/${pr.id}/runs` })).json();
    expect(runs[0].cost_usd).toBe(run!.costUsd);

    await app.close();
  });

  it('logs one prompt-assembly event per prompt with run id and model, never the prompt text (M8)', async () => {
    const CANARY = 'CANARY_M8_c41e';
    const app = await buildApp({
      config: config(),
      db: pg.handle.db,
      overrides: {
        embedder: new MockEmbedder(),
        git: new MockGitClient({ diff: DIFF.replace('sk_live_xxx', `${CANARY}_DIFF`) }),
        secrets: new MockSecretsProvider({}),
        github: new MockGitHubClient(),
        llm: { openai: new MockLLMProvider('openai', { structured: REVIEW_FIXTURE }) },
      },
    });
    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'Logged', provider: 'openai', model: 'gpt-4.1', system_prompt: `sec ${CANARY}_SYSTEM` },
      })
    ).json();
    const skillId = (
      await app.inject({
        method: 'POST',
        url: '/skills',
        payload: { name: 'm8-canary', description: 'Use when X.', type: 'rubric', body: `${CANARY}_SKILL` },
      })
    ).json().id;
    await app.inject({
      method: 'POST',
      url: `/agents/${agent.id}/skills`,
      payload: { skills: [{ skill_id: skillId, enabled: true }] },
    });
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    await pg.handle.db
      .update(t.pullRequests)
      .set({ title: `Add ${CANARY}_TITLE`, body: `${CANARY}_BODY` })
      .where(eq(t.pullRequests.id, pr.id));
    const [agentRow] = await pg.handle.db.select().from(t.agents).where(eq(t.agents.id, agent.id));

    const lines: { msg?: string; obj: Record<string, unknown>; data?: unknown }[] = [];
    const push = (obj: unknown, msg?: string) => {
      const o = obj as Record<string, unknown>;
      lines.push({ msg, obj: o, data: o.data });
    };
    const log = { info: push, warn: push, error: push, debug: push };
    const { runs } = await new ReviewService(app.container).runReview(workspaceId, pr.id, [agentRow!], log);
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });
    const runId = runs[0]!.run_id;

    const prompts = lines.filter((l) => (l.data as { type?: string } | undefined)?.type === 'prompt_assembly');
    expect(prompts).toHaveLength(1);
    expect(prompts[0]!.data).toMatchObject({ run_id: runId, model: 'gpt-4.1', call: 1, calls: 1 });
    expect(prompts[0]!.obj).toMatchObject({ runIds: [runId], prId: pr.id, agent: 'Logged' });
    const trace = (await app.inject({ method: 'GET', url: `/runs/${runId}/trace` })).json();
    expect(trace.log.filter((l: { msg: string }) => l.msg.startsWith('prompt 1/1: '))).toHaveLength(1);

    const assembled = JSON.stringify(trace.prompt_assembly);
    for (const part of ['SYSTEM', 'SKILL', 'TITLE', 'BODY', 'DIFF']) expect(assembled).toContain(`${CANARY}_${part}`);
    for (const out of [lines, trace.log, app.container.runBus.buffer(runId)]) {
      expect(JSON.stringify(out)).not.toContain(CANARY);
    }
    await app.close();
  });

  async function traceSkillsFor(app: Awaited<ReturnType<typeof appWith>>, agentId: string) {
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const res = await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId } });
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });
    const trace = (await app.inject({ method: 'GET', url: `/runs/${res.json().runs[0].run_id}/trace` })).json();
    return trace.prompt_assembly.skills;
  }

  it('puts only skills enabled for the agent and globally into the prompt, in link order', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'Skilled', provider: 'openai', model: 'gpt-4.1', system_prompt: 'sec' },
      })
    ).json();
    const skill = async (name: string) =>
      (
        await app.inject({
          method: 'POST',
          url: '/skills',
          payload: { name, description: 'Use when X.', type: 'rubric', body: `Rule of ${name}.` },
        })
      ).json().id as string;
    const on = await skill('prompt-on');
    const offForAgent = await skill('prompt-off-agent');
    const offGlobally = await skill('prompt-off-global');
    const second = await skill('prompt-second');
    await app.inject({ method: 'PUT', url: `/skills/${offGlobally}`, payload: { enabled: false } });
    await app.inject({
      method: 'POST',
      url: `/agents/${agent.id}/skills`,
      payload: {
        skills: [
          { skill_id: offGlobally, enabled: true },
          { skill_id: on, enabled: true },
          { skill_id: offForAgent, enabled: false },
          { skill_id: second, enabled: true },
        ],
      },
    });
    const [ws] = await pg.handle.db.insert(t.workspaces).values({ name: `other-${Math.random()}` }).returning();
    const [foreign] = await pg.handle.db
      .insert(t.skills)
      .values({ workspaceId: ws!.id, name: 'foreign', description: 'd', type: 'custom', source: 'manual', body: 'Foreign rule.' })
      .returning();
    await pg.handle.db.insert(t.agentSkills).values({ agentId: agent.id, skillId: foreign!.id, order: 9 });

    expect(await traceSkillsFor(app, agent.id)).toBe(
      '### prompt-on\nRule of prompt-on.\n\n### prompt-second\nRule of prompt-second.',
    );
    await app.close();
  });

  it('leaves the skills block out when the agent has no enabled skills', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'Bare', provider: 'openai', model: 'gpt-4.1', system_prompt: 'sec' },
      })
    ).json();
    expect(await traceSkillsFor(app, agent.id)).toBeNull();
    await app.close();
  });

  it('reports a run as done only once its trace is saved', async () => {
    const saveRunTrace = ReviewRepository.prototype.saveRunTrace;
    const slowSave = vi
      .spyOn(ReviewRepository.prototype, 'saveRunTrace')
      .mockImplementation(async function (this: ReviewRepository, runId, trace) {
        await new Promise((r) => setTimeout(r, 300));
        return saveRunTrace.call(this, runId, trace);
      });
    try {
      const app = await appWith(REVIEW_FIXTURE);
      const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
      const agent = (
        await app.inject({
          method: 'POST',
          url: '/agents',
          payload: { name: 'Slow trace', provider: 'openai', model: 'gpt-4.1', system_prompt: 'sec' },
        })
      ).json();
      const res = await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId: agent.id } });

      await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });
      const trace = await app.inject({ method: 'GET', url: `/runs/${res.json().runs[0].run_id}/trace` });

      expect(trace.statusCode).toBe(200);
      await app.close();
    } finally {
      slowSave.mockRestore();
    }
  });

  it('derives the PR intent once, puts it in the prompt and trace, and reuses it on the next run', async () => {
    const intentLlm = new MockLLMProvider('openai', {
      structuredBySchema: {
        PrIntentClassification: {
          category: 'feat',
          summary: 'Adds rate limiting.',
          in_scope: ['limiter'],
          out_of_scope: [],
          injection_suspected: false,
        },
      },
    });
    const app = await appWith(REVIEW_FIXTURE, 'openai', intentLlm);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'Intent', provider: 'openai', model: 'gpt-4.1', system_prompt: 's' },
      })
    ).json();

    const first = await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId: agent.id } });
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });
    const trace = (await app.inject({ method: 'GET', url: `/runs/${first.json().runs[0].run_id}/trace` })).json();
    expect(trace.prompt_assembly.intent).toContain('"category": "feat"');
    expect(trace.prompt_assembly.user).toContain('## PR intent');
    expect(trace.log.some((l: { msg: string }) => l.msg.startsWith('intent: category=feat'))).toBe(true);

    const second = await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId: agent.id } });
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 2 });
    const trace2 = (await app.inject({ method: 'GET', url: `/runs/${second.json().runs[0].run_id}/trace` })).json();
    expect(trace2.log.some((l: { msg: string }) => l.msg.startsWith('intent: cached'))).toBe(true);
    expect(intentLlm.calls.filter((c) => c.method === 'completeStructured')).toHaveLength(1);
    await app.close();
  });

  it('falls back to a rule-based low-confidence intent when no intent model is reachable', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'NoIntentModel', provider: 'openai', model: 'gpt-4.1', system_prompt: 's' },
      })
    ).json();

    const res = await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId: agent.id } });
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });
    const trace = (await app.inject({ method: 'GET', url: `/runs/${res.json().runs[0].run_id}/trace` })).json();
    expect(trace.log.some((l: { msg: string }) => l.msg.startsWith('intent:') && l.msg.includes('fallback'))).toBe(true);
    expect(trace.prompt_assembly.intent).toContain('confidence: low');
    await app.close();
  });

  it('dual-provider structured output: anthropic provider returns the same Review shape', async () => {
    const app = await appWith(REVIEW_FIXTURE, 'anthropic');
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'Claude Rev', provider: 'anthropic', model: 'claude-x', system_prompt: 'rev' },
      })
    ).json();
    await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId: agent.id } });
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });
    const reviews = (
      await app.inject({ method: 'GET', url: `/pulls/${pr.id}/reviews` })
    ).json();
    expect(reviews[0].findings).toHaveLength(1);
    expect(reviews[0].model).toBe('claude-x');
    await app.close();
  });

  it('finding actions: accept, dismiss', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'ActAgent', provider: 'openai', model: 'gpt-4.1', system_prompt: 's' },
      })
    ).json();
    await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId: agent.id } });
    await waitForPrRuns(pg.handle.db, pr.id, { expected: 1 });
    const reviews = (
      await app.inject({ method: 'GET', url: `/pulls/${pr.id}/reviews` })
    ).json();
    const findingId = reviews[0].findings[0].id;

    const accepted = (
      await app.inject({ method: 'POST', url: `/findings/${findingId}/accept` })
    ).json();
    expect(accepted.finding.accepted_at).not.toBeNull();

    const dismissed = (
      await app.inject({ method: 'POST', url: `/findings/${findingId}/dismiss` })
    ).json();
    expect(dismissed.finding.dismissed_at).not.toBeNull();
    expect(dismissed.finding.accepted_at).toBeNull();

    await app.close();
  });

  it('SSE: /runs/:id/events streams events and completes', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const agent = (
      await app.inject({
        method: 'POST',
        url: '/agents',
        payload: { name: 'SseAgent', provider: 'openai', model: 'gpt-4.1', system_prompt: 's' },
      })
    ).json();
    // The run is synchronous; events are buffered on the bus. Subscribing after
    // the run still replays the buffer (replay-first semantics), then completes.
    const body = (
      await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { agentId: agent.id } })
    ).json();
    const runId = body.runs[0].run_id;

    const sse = await app.inject({ method: 'GET', url: `/runs/${runId}/events` });
    expect(sse.statusCode).toBe(200);
    expect(sse.headers['content-type']).toContain('text/event-stream');
    // The replay buffer should contain our log lines as SSE `data:` frames.
    expect(sse.payload).toContain('Starting review');
    expect(sse.payload).toContain('Citation grounding');
    await app.close();
  });

  it('run all enabled agents reviews with each enabled agent', async () => {
    const app = await appWith(REVIEW_FIXTURE);
    const { pr } = await setupRepoAndPr(pg.handle.db, workspaceId);
    const body = (
      await app.inject({ method: 'POST', url: `/pulls/${pr.id}/review`, payload: { all: true } })
    ).json();
    // seed has 2 enabled agents; we may have created more above in this PR's ws.
    expect(body.runs.length).toBeGreaterThanOrEqual(2);
    await app.close();
  });
});
