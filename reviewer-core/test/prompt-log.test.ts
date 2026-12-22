import { describe, it, expect } from 'vitest';
import { MockLLMProvider } from '../../server/src/adapters/mocks.js';
import { parseUnifiedDiff } from '../../server/src/adapters/git/diff-parser.js';
import { assemblePrompt, reviewPullRequest, type PromptAssemblyEvent, type ReviewEvent } from '../src/index.js';

const C = (name: string) => `CANARY_${name}_7f3a`;

const rawDiff = (file: string, tag: string) =>
  [
    `diff --git a/${file} b/${file}`,
    `--- a/${file}`,
    `+++ b/${file}`,
    '@@ -1,1 +1,2 @@',
    ' const a = 1;',
    `+const secret = '${C(tag)}';`,
  ].join('\n');

const diff = parseUnifiedDiff(`${rawDiff('src/a.ts', 'DIFF_A')}\n${rawDiff('src/b.ts', 'DIFF_B')}\n`);

const parts = {
  system: `review ${C('SYSTEM')}`,
  task: `Review PR #9 '${C('TASK')}'`,
  prDescription: `body ${C('PR_BODY')}`,
  intent: {
    category: 'fix' as const,
    confidence: 'medium' as const,
    intent: C('INTENT'),
    in_scope: [],
    out_of_scope: [],
    sources: [],
  },
  skills: [`### Secure coding\n${C('SKILL')}`, C('SKILL_NO_HEADING')],
  memory: [C('MEMORY')],
  specs: [{ path: 'specs/a.md', text: C('SPEC') }],
  repoMap: C('REPO_MAP'),
  callers: C('CALLERS'),
};

const clean = { verdict: 'approve', summary: 'ok', score: 100, findings: [] };

async function run(strategy: 'single-pass' | 'map-reduce', promptLog?: 'summary' | 'verbose') {
  const events: ReviewEvent[] = [];
  await reviewPullRequest({
    systemPrompt: parts.system,
    model: 'deepseek/deepseek-v4-flash',
    diff,
    llm: new MockLLMProvider('openrouter', { structured: clean }),
    strategy,
    task: parts.task,
    prDescription: parts.prDescription,
    intent: parts.intent,
    skills: parts.skills,
    memory: parts.memory,
    specs: parts.specs,
    repoMap: parts.repoMap,
    callers: parts.callers,
    sessionId: 'acme/api#9:security',
    correlationId: 'run-123',
    ...(promptLog ? { promptLog } : {}),
    onEvent: (e) => events.push(e),
  });
  return events;
}

const promptEvents = (events: ReviewEvent[]) =>
  events.filter((e) => (e.data as PromptAssemblyEvent | undefined)?.type === 'prompt_assembly');

describe('assemblePrompt section stats', () => {
  it('lists every present section in prompt order and sums to the message length plus separators', () => {
    const a = assemblePrompt({ ...parts, diff: diff.raw });
    expect(a.sections.map((s) => s.section)).toEqual([
      'system',
      'task',
      'intent',
      'pr_description',
      'skills',
      'memory',
      'repo_map',
      'specs',
      'callers',
      'diff',
    ]);
    const userSections = a.sections.length - 1;
    const total = a.messages[0]!.content.length + a.messages[1]!.content.length;
    expect(a.sections.reduce((n, s) => n + s.chars, 0) + 2 * (userSections - 1)).toBe(total);
    expect(a.sections.find((s) => s.section === 'skills')!.count).toBe(2);
    expect(a.sections.every((s) => s.items === undefined)).toBe(true);
  });

  it('omits absent sections and marks only wrapUntrusted sections as untrusted_wrapper', () => {
    const a = assemblePrompt({ system: 's', diff: diff.raw });
    expect(a.sections.map((s) => [s.section, s.untrusted_wrapper])).toEqual([
      ['system', false],
      ['diff', true],
    ]);
    const full = assemblePrompt({ ...parts, diff: diff.raw });
    const wrapped = full.sections.filter((s) => s.untrusted_wrapper).map((s) => s.section);
    expect(wrapped).toEqual(['intent', 'pr_description', 'repo_map', 'specs', 'callers', 'diff']);
  });
});

describe('prompt-assembly event', () => {
  it('single-pass: one event with run_id, model, session and approx tokens', async () => {
    const events = promptEvents(await run('single-pass'));
    expect(events).toHaveLength(1);
    const data = events[0]!.data as PromptAssemblyEvent;
    expect(data).toMatchObject({
      run_id: 'run-123',
      model: 'deepseek/deepseek-v4-flash',
      session_id: 'acme/api#9:security',
      call: 1,
      calls: 1,
    });
    expect(data.approx_tokens).toBe(Math.ceil(data.total_chars / 4));
    expect(events[0]!.msg).toBe(
      `prompt 1/1: 10 sections · ${data.total_chars} chars (~${data.approx_tokens} tok) · deepseek/deepseek-v4-flash`,
    );
  });

  it('map-reduce: one event per file chunk', async () => {
    const events = promptEvents(await run('map-reduce'));
    expect(events.map((e) => (e.data as PromptAssemblyEvent).chunk)).toEqual(['src/a.ts', 'src/b.ts']);
    expect(events.map((e) => (e.data as PromptAssemblyEvent).call)).toEqual([1, 2]);
  });

  it('verbose: items carry names, indexes and diff paths only', async () => {
    const [single] = promptEvents(await run('single-pass', 'verbose'));
    const sections = (single!.data as PromptAssemblyEvent).sections;
    const labels = (name: string) => sections.find((s) => s.section === name)!.items!.map((i) => i.label);
    expect(labels('skills')).toEqual(['Secure coding', 'skill-1']);
    expect(labels('specs')).toEqual(['spec-0']);
    expect(labels('memory')).toEqual(['memory-0']);
    expect(labels('diff')).toEqual(['src/a.ts', 'src/b.ts']);

    const mapped = promptEvents(await run('map-reduce', 'verbose'));
    const diffItems = mapped.map(
      (e) => (e.data as PromptAssemblyEvent).sections.find((s) => s.section === 'diff')!.items,
    );
    expect(diffItems.map((items) => items!.map((i) => i.label))).toEqual([['src/a.ts'], ['src/b.ts']]);
  });

  it('never carries section text, in summary or verbose mode', async () => {
    for (const mode of ['summary', 'verbose'] as const) {
      for (const strategy of ['single-pass', 'map-reduce'] as const) {
        const out = JSON.stringify(promptEvents(await run(strategy, mode)));
        expect(out).not.toMatch(/CANARY_\w+_7f3a/);
      }
    }
  });
});
