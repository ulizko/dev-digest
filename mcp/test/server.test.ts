import { describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createApi } from '../src/api.ts';
import { createServer } from '../src/server.ts';

type Handler = (init?: RequestInit) => unknown;
type Routes = Record<string, unknown>;

function fakeApi(routes: Routes) {
  const calls: { key: string; body?: unknown }[] = [];
  const fetchImpl: typeof fetch = async (input, init) => {
    const key = `${init?.method ?? 'GET'} ${new URL(String(input)).pathname}`;
    calls.push({ key, body: init?.body ? JSON.parse(String(init.body)) : undefined });
    if (!(key in routes)) {
      return Response.json({ error: { message: `no route ${key}` } }, { status: 404 });
    }
    const route = routes[key];
    return Response.json(typeof route === 'function' ? (route as Handler)(init) : route);
  };
  return { fetchImpl, calls };
}

async function connect(fetchImpl: typeof fetch, maxWaitMs?: number) {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await createServer(createApi('http://api.test', fetchImpl), { pollMs: 1, maxWaitMs }).connect(serverTransport);
  const client = new Client({ name: 'test', version: '0.0.0' });
  await client.connect(clientTransport);
  return client;
}

const text = (res: unknown) => JSON.stringify((res as { content?: unknown }).content);

const securityAgent = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Security Reviewer',
  description: 'Finds vulnerabilities',
  enabled: true,
  system_prompt: 'secret prompt text',
  model: 'm',
};
const disabledAgent = { ...securityAgent, id: '22222222-2222-4222-8222-222222222222', name: 'Old Reviewer', enabled: false };
const runId = '33333333-3333-4333-8333-333333333333';
const pullId = 'pull-3';

const finding = (over: object) => ({
  severity: 'CRITICAL',
  title: 'SQL injection',
  file: 'src/db.ts',
  start_line: 10,
  end_line: 12,
  rationale: 'User input reaches the query.',
  suggestion: null,
  dismissed_at: null,
  ...over,
});

const review = {
  run_id: runId,
  verdict: 'request_changes',
  score: 40,
  findings: [
    finding({}),
    finding({ severity: 'WARNING', title: 'Weak hash', start_line: 5, end_line: 5, rationale: 'x'.repeat(1000), suggestion: 'Use bcrypt' }),
    finding({ title: 'Known false positive', dismissed_at: '2026-12-01T00:00:00Z' }),
  ],
};

function devDigest(over: Routes = {}) {
  let polls = 0;
  return fakeApi({
    'GET /agents': [securityAgent, disabledAgent],
    'GET /repos': [
      { id: 'repo-1', owner: 'ulizko', name: 'dev-digest' },
      { id: 'repo-2', owner: 'acme', name: 'payments-api' },
    ],
    'GET /repos/repo-1/pulls': [
      { id: pullId, number: 3 },
      { id: 'pull-4', number: 4 },
    ],
    [`GET /pulls/${pullId}`]: { files: [{ path: 'src/db.ts', patch: '@@ -1 +1 @@' }] },
    [`POST /pulls/${pullId}/review`]: { runs: [{ run_id: runId }] },
    [`GET /pulls/${pullId}/runs`]: () => [{ run_id: runId, status: ++polls < 3 ? 'running' : 'done', error: null }],
    [`GET /pulls/${pullId}/reviews`]: [review],
    ...over,
  });
}

describe('list_agents', () => {
  it('returns agents without their prompts', async () => {
    const client = await connect(fakeApi({ 'GET /agents': [securityAgent] }).fetchImpl);

    const res = await client.callTool({ name: 'list_agents', arguments: {} });

    expect(res.isError).toBeFalsy();
    expect(res.structuredContent).toEqual({
      agents: [{ id: securityAgent.id, name: 'Security Reviewer', description: 'Finds vulnerabilities', enabled: true }],
    });
    expect(text(res)).not.toContain('secret prompt text');
  });

  it('tells the caller to start the API when it is down', async () => {
    const client = await connect(async () => {
      throw new TypeError('fetch failed');
    });

    const res = await client.callTool({ name: 'list_agents', arguments: {} });

    expect(res.isError).toBe(true);
    expect(text(res)).toContain('./scripts/dev.sh');
  });

  it('says the API hung instead of calling it unreachable', async () => {
    const client = await connect(async () => {
      throw new DOMException('timed out', 'TimeoutError');
    });

    const res = await client.callTool({ name: 'list_agents', arguments: {} });

    expect(res.isError).toBe(true);
    expect(text(res)).toContain('did not answer /agents within 60s');
  });
});

describe('run_agent_on_pr', () => {
  it('runs the agent, waits for the run and counts open findings', async () => {
    const { fetchImpl, calls } = devDigest();
    const client = await connect(fetchImpl);
    const progress: unknown[] = [];

    const res = await client.callTool(
      { name: 'run_agent_on_pr', arguments: { repo: 'dev-digest', pr: 3, agent: 'security reviewer' } },
      undefined,
      { onprogress: (p) => progress.push(p) },
    );

    expect(res.isError).toBeFalsy();
    expect(res.structuredContent).toMatchObject({
      run_id: runId,
      verdict: 'request_changes',
      score: 40,
      critical: 1,
      warnings: 1,
    });
    expect(calls.find((c) => c.key === `POST /pulls/${pullId}/review`)?.body).toEqual({ agentId: securityAgent.id });
    expect(progress).toHaveLength(2);
  });

  it('points to list_agents when the agent is unknown', async () => {
    const { fetchImpl, calls } = devDigest();
    const client = await connect(fetchImpl);

    const res = await client.callTool({
      name: 'run_agent_on_pr',
      arguments: { repo: 'dev-digest', pr: 3, agent: 'Secutiry Reviewer' },
    });

    expect(res.isError).toBe(true);
    expect(text(res)).toContain('Call list_agents; available: Security Reviewer, Old Reviewer');
    expect(calls.some((c) => c.key.startsWith('POST'))).toBe(false);
  });

  it('refuses a disabled agent before starting a run', async () => {
    const { fetchImpl, calls } = devDigest();
    const client = await connect(fetchImpl);

    const res = await client.callTool({
      name: 'run_agent_on_pr',
      arguments: { repo: 'ulizko/dev-digest', pr: 3, agent: 'Old Reviewer' },
    });

    expect(res.isError).toBe(true);
    expect(text(res)).toContain('is disabled');
    expect(calls.some((c) => c.key.startsWith('POST'))).toBe(false);
  });

  it('refuses a PR without a diff instead of paying for an empty review', async () => {
    const { fetchImpl, calls } = devDigest({ [`GET /pulls/${pullId}`]: { files: [{ path: 'a.ts', patch: null }] } });
    const client = await connect(fetchImpl);

    const res = await client.callTool({
      name: 'run_agent_on_pr',
      arguments: { repo: 'dev-digest', pr: 3, agent: 'Security Reviewer' },
    });

    expect(res.isError).toBe(true);
    expect(text(res)).toContain('no diff');
    expect(calls.some((c) => c.key.startsWith('POST'))).toBe(false);
  });

  it('reports why a run failed', async () => {
    const { fetchImpl } = devDigest({
      [`GET /pulls/${pullId}/runs`]: [{ run_id: runId, status: 'failed', error: 'OPENROUTER_API_KEY is not set' }],
    });
    const client = await connect(fetchImpl);

    const res = await client.callTool({
      name: 'run_agent_on_pr',
      arguments: { repo: 'dev-digest', pr: 3, agent: securityAgent.id },
    });

    expect(res.isError).toBe(true);
    expect(text(res)).toContain('OPENROUTER_API_KEY is not set');
  });

  it('gives back the run_id when the review outlasts the wait', async () => {
    const { fetchImpl } = devDigest({
      [`GET /pulls/${pullId}/runs`]: [{ run_id: runId, status: 'running', error: null, ran_at: new Date().toISOString() }],
    });
    const client = await connect(fetchImpl, 5);

    const res = await client.callTool({
      name: 'run_agent_on_pr',
      arguments: { repo: 'dev-digest', pr: 3, agent: 'Security Reviewer' },
    });

    expect(res.isError).toBe(true);
    expect(text(res)).toContain(`Run ${runId} is still running`);
    expect(text(res)).toContain('Call get_findings with this run_id again later');
  });

  it('lists what exists when the repo or the PR is unknown', async () => {
    const client = await connect(devDigest().fetchImpl);

    const noRepo = await client.callTool({
      name: 'run_agent_on_pr',
      arguments: { repo: 'demo', pr: 3, agent: 'Security Reviewer' },
    });
    const noPr = await client.callTool({
      name: 'run_agent_on_pr',
      arguments: { repo: 'dev-digest', pr: 99, agent: 'Security Reviewer' },
    });

    expect(noRepo.isError).toBe(true);
    expect(text(noRepo)).toContain('ulizko/dev-digest, acme/payments-api');
    expect(noPr.isError).toBe(true);
    expect(text(noPr)).toContain('#3, #4');
  });
});

describe('get_findings', () => {
  it('returns open findings in a compact shape', async () => {
    const client = await connect(devDigest().fetchImpl);

    const res = await client.callTool({ name: 'get_findings', arguments: { repo: 'dev-digest', pr: 3, run_id: runId } });

    expect(res.isError).toBeFalsy();
    const { verdict, findings } = res.structuredContent as {
      verdict: string;
      findings: { title: string; location: string; rationale: string; suggestion?: string }[];
    };
    expect(verdict).toBe('request_changes');
    expect(findings.map((f) => f.title)).toEqual(['SQL injection', 'Weak hash']);
    expect(findings[0]).not.toHaveProperty('suggestion');
    expect(findings[0]!.location).toBe('src/db.ts:10-12');
    expect(findings[1]!.location).toBe('src/db.ts:5');
    expect(findings[1]!.rationale.length).toBe(400);
    expect(findings[1]!.suggestion).toBe('Use bcrypt');
  });

  it('tells a still running run from a failed or unknown one', async () => {
    const otherRun = '44444444-4444-4444-8444-444444444444';
    const startedAt = new Date(Date.now() - 20 * 60_000).toISOString();
    const client = await connect(
      devDigest({
        [`GET /pulls/${pullId}/reviews`]: [],
        [`GET /pulls/${pullId}/runs`]: [
          { run_id: runId, status: 'running', error: null, ran_at: startedAt },
          { run_id: otherRun, status: 'failed', error: 'model timed out', ran_at: startedAt },
        ],
      }).fetchImpl,
    );
    const findings = (run_id: string) =>
      client.callTool({ name: 'get_findings', arguments: { repo: 'dev-digest', pr: 3, run_id } });

    const running = await findings(runId);
    const failed = await findings(otherRun);
    const unknown = await findings('55555555-5555-4555-8555-555555555555');

    expect(running.isError).toBe(true);
    expect(text(running)).toContain('still running (20 min so far)');
    expect(text(failed)).toContain('ended as failed: model timed out');
    expect(text(unknown)).toContain('not in the history of PR #3');
  });
});

describe('get_conventions', () => {
  it('returns only accepted conventions with their evidence', async () => {
    const { fetchImpl } = devDigest({
      'GET /repos/repo-1/conventions': [
        {
          rule: 'Routes validate with zod schemas',
          evidence_path: 'server/src/app.ts',
          evidence_location: { start_line: 10, end_line: 14, sha: 'abc123' },
          accepted: true,
        },
        { rule: 'Old rule without lines', evidence_path: 'AGENTS.md', evidence_location: null, accepted: true },
        { rule: 'Pending candidate', evidence_path: 'x.ts', evidence_location: null, accepted: false },
      ],
    });
    const client = await connect(fetchImpl);

    const res = await client.callTool({ name: 'get_conventions', arguments: { repo: 'ulizko/dev-digest' } });

    expect(res.isError).toBeFalsy();
    expect(res.structuredContent).toEqual({
      conventions: [
        { rule: 'Routes validate with zod schemas', path: 'server/src/app.ts', lines: '10-14', sha: 'abc123' },
        { rule: 'Old rule without lines', path: 'AGENTS.md' },
      ],
    });
  });

  it('points to the Conventions page when nothing is accepted', async () => {
    const client = await connect(devDigest({ 'GET /repos/repo-1/conventions': [] }).fetchImpl);

    const res = await client.callTool({ name: 'get_conventions', arguments: { repo: 'dev-digest' } });

    expect(res.structuredContent).toMatchObject({ conventions: [], note: expect.stringContaining('Conventions page') });
  });
});

describe('get_blast_radius', () => {
  const group = (n: number) => ({
    symbol: `sym${n}`,
    file: 'src/a.ts',
    callers: [{ name: 'handler', file: 'src/routes.ts', line: 42 }],
    endpoints_affected: ['GET /pulls'],
    crons_affected: ['nightly'],
  });
  const blast = (over: object = {}) => ({
    changed_symbols: [],
    downstream: [group(1)],
    summary: '1 symbol reaches 1 endpoint',
    sha: 'abc',
    degraded: false,
    reason: null,
    ...over,
  });

  it('returns a compact caller map and refreshes the PR first', async () => {
    const { fetchImpl, calls } = devDigest({ [`GET /pulls/${pullId}/blast`]: blast() });
    const client = await connect(fetchImpl);

    const res = await client.callTool({ name: 'get_blast_radius', arguments: { repo: 'dev-digest', pr: 3 } });

    expect(res.isError).toBeFalsy();
    expect(res.structuredContent).toEqual({
      summary: '1 symbol reaches 1 endpoint',
      degraded: false,
      symbols: [{ symbol: 'sym1', file: 'src/a.ts', callers: ['src/routes.ts:42 (handler)'], endpoints: ['GET /pulls'], crons: ['nightly'] }],
    });
    const keys = calls.map((c) => c.key);
    expect(keys.indexOf(`GET /pulls/${pullId}`)).toBeLessThan(keys.indexOf(`GET /pulls/${pullId}/blast`));
  });

  it('passes the degraded reason through', async () => {
    const client = await connect(devDigest({ [`GET /pulls/${pullId}/blast`]: blast({ degraded: true, reason: 'index_partial' }) }).fetchImpl);

    const res = await client.callTool({ name: 'get_blast_radius', arguments: { repo: 'dev-digest', pr: 3 } });

    expect(res.structuredContent).toMatchObject({ degraded: true, reason: 'index_partial' });
  });

  it('caps the symbols and counts the rest', async () => {
    const downstream = Array.from({ length: 30 }, (_, i) => group(i));
    const client = await connect(devDigest({ [`GET /pulls/${pullId}/blast`]: blast({ downstream }) }).fetchImpl);

    const res = await client.callTool({ name: 'get_blast_radius', arguments: { repo: 'dev-digest', pr: 3 } });

    const data = res.structuredContent as { symbols: unknown[]; omitted_symbols: number };
    expect(data.symbols).toHaveLength(25);
    expect(data.omitted_symbols).toBe(5);
  });

  it('names the known PRs for an unknown PR', async () => {
    const client = await connect(devDigest().fetchImpl);

    const res = await client.callTool({ name: 'get_blast_radius', arguments: { repo: 'dev-digest', pr: 99 } });

    expect(res.isError).toBe(true);
    expect(text(res)).toContain('not in DevDigest');
  });

  it('is advertised as read-only', async () => {
    const client = await connect(devDigest().fetchImpl);

    const { tools } = await client.listTools();

    expect(tools.find((t) => t.name === 'get_blast_radius')?.annotations).toMatchObject({ readOnlyHint: true });
  });
});
