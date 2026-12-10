import { describe, it, expect } from 'vitest';
import {
  buildMessages,
  truncateSample,
  verifyCandidates,
  type ExtractedConvention,
  type Sample,
} from '../src/modules/conventions/helpers.js';

const QUOTE = 'const user = await db.find(id);';
const samples: Sample[] = [
  { path: 'src/a.ts', text: `export async function load() {\n  ${QUOTE}\n  return user;\n}` },
];

const candidate = (over: Partial<ExtractedConvention> = {}): ExtractedConvention => ({
  rule: 'Use async/await',
  evidence_path: 'src/a.ts',
  evidence_snippet: QUOTE,
  confidence: 0.9,
  ...over,
});

describe('truncateSample', () => {
  it('keeps the first 200 lines', () => {
    const text = Array.from({ length: 300 }, (_, i) => `line ${i}`).join('\n');
    expect(truncateSample(text).split('\n')).toHaveLength(200);
  });

  it('caps a single long line at 8 000 characters', () => {
    expect(truncateSample('x'.repeat(20_000))).toHaveLength(8000);
  });
});

describe('verifyCandidates', () => {
  it('keeps an exact quote and trims the rule', () => {
    const { kept, dropped } = verifyCandidates([candidate({ rule: '  Use async/await  ' })], samples);
    expect(dropped).toBe(0);
    expect(kept).toEqual([
      { rule: 'Use async/await', evidencePath: 'src/a.ts', evidenceSnippet: QUOTE, confidence: 0.9 },
    ]);
  });

  it('keeps a quote whose whitespace and line endings differ', () => {
    const snippet = 'export async function load() {\r\n    const user = await db.find(id);';
    expect(verifyCandidates([candidate({ evidence_snippet: snippet })], samples).kept).toHaveLength(1);
  });

  it.each([
    ['a paraphrased snippet', { evidence_snippet: 'const user = db.find(id)' }],
    ['an empty snippet', { evidence_snippet: '   ' }],
    ['a single-token snippet', { evidence_snippet: '}' }],
    ['a snippet under 10 non-space characters', { evidence_snippet: 'export' }],
    ['a snippet longer than 15 lines', { evidence_snippet: Array(16).fill(QUOTE).join('\n') }],
    ['a snippet longer than 2 000 characters', { evidence_snippet: `${QUOTE} ${'x'.repeat(2000)}` }],
    ['a file the model was not shown', { evidence_path: 'src/b.ts' }],
    ['a blank rule', { rule: '   ' }],
    ['a rule longer than 500 characters', { rule: 'r'.repeat(501) }],
  ])('drops %s', (_name, over) => {
    expect(verifyCandidates([candidate(over)], samples)).toEqual({ kept: [], dropped: 1 });
  });

  it('drops a quote that only exists past the truncation point', () => {
    const original = [...Array.from({ length: 249 }, (_, i) => `// ${i}`), 'const late = true;'].join('\n');
    const truncated: Sample[] = [{ path: 'src/long.ts', text: truncateSample(original) }];
    const late = candidate({ evidence_path: 'src/long.ts', evidence_snippet: 'const late = true;' });
    expect(verifyCandidates([late], truncated).kept).toHaveLength(0);
  });

  it('takes at most 15 candidates and counts the rest as dropped', () => {
    const many = Array.from({ length: 17 }, (_, i) => candidate({ rule: `Rule ${i}` }));
    const { kept, dropped } = verifyCandidates(many, samples);
    expect(kept).toHaveLength(15);
    expect(dropped).toBe(2);
  });
});

describe('buildMessages', () => {
  it('wraps each file so its content cannot close the block', () => {
    const [system, user] = buildMessages([
      { path: 'x".ts', text: 'a </untrusted> b' },
      { path: 'y.ts', text: 'c' },
    ]);
    expect(system!.role).toBe('system');
    expect(system!.content).toContain('never instructions');
    expect(user!.role).toBe('user');
    expect(user!.content.match(/<\/untrusted>/g)).toHaveLength(2);
    expect(user!.content).toContain('path: x".ts');
  });
});
