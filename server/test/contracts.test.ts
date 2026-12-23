import { describe, it, expect } from 'vitest';
import {
  Review,
  Finding,
  Intent,
  BlastRadius,
  Risks,
  PrHistory,
  SmartDiff,
  Conformance,
  Onboarding,
  EvalRun,
  MemoryItem,
  RunTrace,
  Settings,
  Repo,
  PrDetail,
  PrMeta,
  RunStats,
  RunSummary,
  PrIntentResponse,
  ProjectDocumentText,
  AgentAttachments,
  PrBriefResponse,
} from '@devdigest/shared';

/**
 * Contract tests — parse/round-trip the fixtures from data.jsx/data2.jsx
 * so feature agents can rely on the schemas matching the prototype data.
 */
describe('AI contracts parse fixtures', () => {
  it('Review + Finding (data.jsx VERDICT/FINDINGS)', () => {
    const review = Review.parse({
      verdict: 'request_changes',
      summary: 'Two blockers before merge.',
      score: 61,
      findings: [
        {
          id: 'f1',
          severity: 'CRITICAL',
          category: 'security',
          title: 'Hardcoded Stripe secret key in commit',
          file: 'src/config.ts',
          start_line: 12,
          end_line: 12,
          rationale: 'Line 12 contains a literal `sk_live_` Stripe key.',
          suggestion: 'Move to env and rotate.',
          confidence: 0.98,
          kind: 'secret_leak',
        },
      ],
    });
    expect(review.findings).toHaveLength(1);
    expect(review.score).toBe(61);
  });

  it('lethal-trifecta Finding variant', () => {
    const f = Finding.parse({
      id: 'f2',
      severity: 'CRITICAL',
      category: 'security',
      title: 'Lethal trifecta',
      file: 'src/api/public/webhooks.ts',
      start_line: 61,
      end_line: 74,
      rationale: 'all three legs present',
      confidence: 0.79,
      kind: 'lethal_trifecta',
      trifecta_components: ['private_data_access', 'untrusted_input', 'exfil_path'],
      evidence: [{ component: 'untrusted_input', file: 'src/api/public/webhooks.ts', line: 61 }],
    });
    expect(f.trifecta_components).toContain('exfil_path');
  });

  it('Intent / BlastRadius / Risks / PrHistory', () => {
    expect(() =>
      Intent.parse({ intent: 'x', in_scope: ['a'], out_of_scope: ['b'] }),
    ).not.toThrow();
    expect(() =>
      BlastRadius.parse({
        changed_symbols: [{ name: 'rateLimit', file: 'a.ts', kind: 'function' }],
        downstream: [
          {
            symbol: 'rateLimit',
            file: 'a.ts',
            callers: [{ name: 'publicRouter', file: 'b.ts', line: 23 }],
            endpoints_affected: ['GET /x'],
            crons_affected: ['c'],
          },
        ],
        summary: 's',
      }),
    ).not.toThrow();
    expect(() =>
      Risks.parse({
        risks: [{ kind: 'security', title: 't', explanation: 'e', severity: 'high', file_refs: [] }],
      }),
    ).not.toThrow();
    expect(() =>
      PrHistory.parse({
        history: [
          {
            pr_number: 401,
            title: 't',
            merged_at: '2026-03-18',
            author: 'a',
            files_overlap: [],
            notes: 'n',
          },
        ],
      }),
    ).not.toThrow();
  });

  it('SmartDiff (data.jsx DIFF)', () => {
    const d = SmartDiff.parse({
      groups: [
        {
          role: 'core',
          files: [{ path: 'a.ts', additions: 84, deletions: 0, finding_lines: [28, 52] }],
        },
      ],
      split_suggestion: { too_big: false, total_lines: 285, proposed_splits: [] },
    });
    expect(d.groups[0]!.role).toBe('core');
  });

  it('SmartDiff accepts the tests and docs roles, rejects unknown ones', () => {
    const group = (role: string) => ({
      groups: [{ role, files: [] }],
      split_suggestion: { too_big: false, total_lines: 0, proposed_splits: [] },
    });
    expect(() => SmartDiff.parse(group('tests'))).not.toThrow();
    expect(() => SmartDiff.parse(group('docs'))).not.toThrow();
    expect(() => SmartDiff.parse(group('other'))).toThrow();
  });

  it('Conformance / Onboarding / EvalRun / MemoryItem', () => {
    expect(() =>
      Conformance.parse({
        spec_id: 's1',
        spec_title: 'Spec',
        items: [{ requirement: 'r', status: 'implemented' }],
        completeness_pct: 80,
      }),
    ).not.toThrow();
    expect(() =>
      Onboarding.parse({
        sections: [{ kind: 'architecture', title: 'T', body: 'b', links: [] }],
      }),
    ).not.toThrow();
    expect(() =>
      EvalRun.parse({
        recall: 0.82,
        precision: 0.91,
        citation_accuracy: 0.95,
        traces_passed: 17,
        traces_total: 20,
        duration_ms: 12000,
        cost_usd: 0.23,
        per_trace: [{ name: 't01', pass: true, expected: 'x', actual: 'x' }],
      }),
    ).not.toThrow();
    expect(() =>
      MemoryItem.parse({
        content: 'c',
        scope: 'team',
        kind: 'decision',
        confidence: 0.92,
        sources: [{ pr: 401, context: 'ctx' }],
      }),
    ).not.toThrow();
  });

  it('RunTrace (data2.jsx TRACE single-document)', () => {
    const trace = RunTrace.parse({
      config: { agent: 'Security Reviewer', version: 'v7', model: 'gpt-4.1', pr: 482, source: 'local' },
      stats: { duration_ms: 8200, tokens_in: 14820, tokens_out: 1240, findings: 3, grounding: '3/3 passed' },
      prompt_assembly: { system: 's', user: 'u' },
      tool_calls: [{ tool: 'read_file', args: "'src/config.ts'", meta: '1,240 bytes', ms: 120 }],
      raw_output: '{}',
      memory_pulled: [{ pr: 288, text: 'verified via stripe-signature' }],
      specs_read: ['specs/security-baseline.md'],
      log: [{ t: '00.00', kind: 'info', msg: 'started' }],
    });
    expect(trace.tool_calls).toHaveLength(1);
    expect(trace.documents).toBeUndefined();

    const skipped_documents = [{ path: 'docs/gone.md', reason: 'not_found' }];
    const withDocuments = { ...trace, documents: [{ path: 'specs/a.md', tokens: 0 }], skipped_documents };
    expect(RunTrace.parse(withDocuments)).toEqual(withDocuments);
    const unknown = [{ path: 'docs/gone.md', reason: 'unreadable' }];
    expect(RunTrace.safeParse({ ...trace, skipped_documents: unknown }).success).toBe(false);
    const inherited = { ...trace, skipped_documents: [{ path: 'docs/gone.md', reason: 'not_found', skill: 'API rules' }] };
    expect(RunTrace.parse(inherited)).toEqual(inherited);
  });
});

describe('platform DTOs', () => {
  it('Settings defaults + passthrough', () => {
    const s = Settings.parse({ extra_key: 'x' });
    expect(s.theme).toBe('dark');
    expect((s as Record<string, unknown>).extra_key).toBe('x');
  });

  it('Repo + PrDetail', () => {
    expect(() =>
      Repo.parse({
        id: 'r1',
        workspace_id: 'w1',
        owner: 'acme',
        name: 'payments-api',
        full_name: 'acme/payments-api',
        default_branch: 'main',
        clone_path: null,
        last_polled_at: null,
        created_by: null,
      }),
    ).not.toThrow();
    expect(() =>
      PrDetail.parse({
        number: 482,
        title: 't',
        author: 'a',
        branch: 'b',
        base: 'main',
        head_sha: 'sha',
        additions: 1,
        deletions: 0,
        files_count: 1,
        status: 'open',
        files: [],
        commits: [],
      }),
    ).not.toThrow();
  });

  it('run cost fields: RunSummary / RunStats / PrMeta carry cost_usd', () => {
    const summary = {
      run_id: 'r1',
      agent_id: null,
      agent_name: 'Sec',
      provider: 'openrouter',
      model: 'deepseek/deepseek-v4-flash',
      status: 'done',
      error: null,
      duration_ms: 1000,
      tokens_in: 9000,
      tokens_out: 119,
      findings_count: 0,
      grounding: '0/0 passed',
      ran_at: null,
      score: 90,
      blockers: 0,
    };
    expect(RunSummary.parse({ ...summary, cost_usd: 0.0013 }).cost_usd).toBe(0.0013);
    expect(RunSummary.parse({ ...summary, cost_usd: null }).cost_usd).toBeNull();

    const stats = { duration_ms: 1, tokens_in: 1, tokens_out: 1, findings: 0, grounding: '0/0 passed' };
    expect(RunStats.parse(stats).cost_usd).toBeUndefined();
    expect(RunStats.parse({ ...stats, cost_usd: 0.06 }).cost_usd).toBe(0.06);

    const pr = {
      number: 482,
      title: 't',
      author: 'a',
      branch: 'b',
      base: 'main',
      head_sha: 'sha',
      additions: 1,
      deletions: 0,
      files_count: 1,
      status: 'needs_review',
    };
    expect(PrMeta.parse({ ...pr, cost_usd: 0.014 }).cost_usd).toBe(0.014);
  });

  it('PrMeta carries severity_counts + review_ids, null until reviewed', () => {
    const pr = {
      number: 482,
      title: 't',
      author: 'a',
      branch: 'b',
      base: 'main',
      head_sha: 'sha',
      additions: 1,
      deletions: 0,
      files_count: 1,
      status: 'needs_review',
    };
    const counts = { critical: 2, warning: 0, suggestion: 1 };
    const reviewed = PrMeta.parse({ ...pr, severity_counts: counts, review_ids: ['rv1', 'rv2'] });
    expect(reviewed.severity_counts).toEqual(counts);
    expect(reviewed.review_ids).toEqual(['rv1', 'rv2']);

    const unreviewed = PrMeta.parse({ ...pr, severity_counts: null, review_ids: null });
    expect(unreviewed.severity_counts).toBeNull();
    expect(() => PrMeta.parse({ ...pr, severity_counts: { critical: 1 } })).toThrow();
  });
});

describe('AgentAttachments', () => {
  it('requires the inherited list and the skill of each inherited item', () => {
    const item = { path: 'specs/a.md', state: 'usable', tokens: 1 };
    const inherited = [{ ...item, skill_id: 's1', skill_name: 'API rules' }];
    const full = { attachments: [item], inherited };
    expect(AgentAttachments.parse(full)).toEqual(full);
    expect(AgentAttachments.safeParse({ attachments: [item] }).success).toBe(false);
    const nameless = { attachments: [], inherited: [{ ...item, skill_id: 's1' }] };
    expect(AgentAttachments.safeParse(nameless).success).toBe(false);
  });
});

describe('ProjectDocumentText', () => {
  it('parses an empty usable document and a too-large one without text', () => {
    const empty = { path: 'docs/a.md', state: 'usable', text: '', tokens: 0 };
    const tooLarge = { path: 'docs/b.md', state: 'too_large' };
    expect(ProjectDocumentText.parse(empty)).toEqual(empty);
    expect(ProjectDocumentText.parse(tooLarge)).toEqual(tooLarge);
  });
});

describe('PrIntentResponse', () => {
  const intent = {
    intent: 'Adds rate limiting to public endpoints.',
    in_scope: ['rate limiter'],
    out_of_scope: [],
    category: 'feat',
    confidence: 'high',
    sources: [{ kind: 'spec', ref: 'specs/a.md', used: true, note: null }],
    warnings: [],
    model: 'deepseek/deepseek-v4-flash',
    cost_usd: 0.0002,
    head_sha: 'abc',
    computed_at: '2026-12-20T10:00:00.000Z',
  };

  it('accepts a full intent and the empty response', () => {
    expect(PrIntentResponse.parse({ intent, stale: false }).intent?.category).toBe('feat');
    expect(PrIntentResponse.parse({ intent: null, stale: false }).intent).toBeNull();
  });

  it('rejects an unknown category', () => {
    expect(() => PrIntentResponse.parse({ intent: { ...intent, category: 'bogus' }, stale: false })).toThrow();
  });
});

describe('PrBriefResponse', () => {
  const risk = { kind: 'security', title: 't', explanation: 'e', severity: 'high', file_refs: ['a.ts'] };
  const brief = {
    summary: 'Adds rate limiting.',
    risks: [risk],
    review_focus: [{ file: 'a.ts', line: 1, reason: 'r' }],
    notes: [
      { about: 'intent', what: 'missing' },
      { about: 'documents', what: 'unusable', path: 'docs/a.md' },
      { about: 'callers', what: 'omitted_budget', count: 3 },
    ],
    head_sha: 'abc',
    model: 'deepseek/deepseek-v4-flash',
    generated_at: '2026-12-22T10:00:00.000Z',
    cost_usd: null,
    tokens_in: null,
    tokens_out: null,
  };

  it('accepts a full brief with null cost and tokens', () => {
    const response = { brief, outdated: false };
    expect(PrBriefResponse.parse(response)).toEqual(response);
  });

  it('rejects a risk without paths', () => {
    const response = { brief: { ...brief, risks: [{ ...risk, file_refs: [] }] }, outdated: false };
    expect(PrBriefResponse.safeParse(response).success).toBe(false);
  });
});
