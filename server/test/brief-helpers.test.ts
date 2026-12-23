import { describe, it, expect } from 'vitest';
import { BriefAnswer, changedLines, cleanText, verifyAnswer } from '../src/modules/brief/helpers.js';

// new lines 10..12: context 10, added 11, context 12; second hunk adds 20, 21
const patch = '@@ -10,2 +10,3 @@\n a\n+b\n c\n@@ -18,1 +19,3 @@\n x\n+y\n+z\n\\ No newline at end of file';
const files = [
  { path: 'a.ts', patch },
  { path: 'deleted.ts', patch: '@@ -5,2 +4,0 @@\n-one\n-two' },
  { path: 'binary.png', patch: null },
  { path: 'shared.ts', patch: '@@ -1 +1,2 @@\n a\n+b' },
];
const caller = (file: string, line: number) => ({ name: 'n', file, line });
const map = {
  downstream: [
    {
      symbol: 's',
      file: 'a.ts',
      callers: [caller('map.ts', 7), caller('other.ts', 9), caller('shared.ts', 40)],
      endpoints_affected: [],
      crons_affected: [],
    },
  ],
};

const risk = (over: Partial<BriefAnswer['risks'][number]> = {}) => ({
  kind: 'k',
  title: 't',
  explanation: 'e',
  severity: 'low' as const,
  file_refs: ['a.ts'],
  ...over,
});
const item = (file: string, line: number, reason = 'r') => ({ file, line, reason });
const verify = (risks: BriefAnswer['risks'], review_focus: BriefAnswer['review_focus'] = []) =>
  verifyAnswer({ summary: 's', risks, review_focus }, files, map);
const places = (items: { file: string; line: number }[]) => items.map((i) => `${i.file}:${i.line}`);

describe('changedLines', () => {
  it('takes added lines, or old numbers of a delete-only patch, or nothing', () => {
    expect(changedLines(patch)).toEqual([11, 20, 21]);
    expect(changedLines(files[1]!.patch)).toEqual([5, 6]);
    expect(changedLines(null)).toBeNull();
  });
});

describe('verifyAnswer', () => {
  it('AC-9: keeps PR and map paths, and only risks with at least one', () => {
    const { risks, dropped } = verify([
      risk({ title: 'mixed', file_refs: ['a.ts', 'map.ts', 'invented.ts'] }),
      risk({ title: 'invented', file_refs: ['invented.ts'] }),
    ]);
    expect(risks.map((r) => [r.title, r.file_refs])).toEqual([['mixed', ['a.ts', 'map.ts']]]);
    expect(dropped).toBe(3);
  });

  it('AC-12: drops an unknown file, a PR file without lines and a wrong line of a map file', () => {
    const { reviewFocus } = verify(
      [],
      [item('invented.ts', 1), item('binary.png', 1), item('map.ts', 9), item('map.ts', 7), item('a.ts', 11)],
    );
    expect(places(reviewFocus)).toEqual(['map.ts:7', 'a.ts:11']);
  });

  it('AC-13: moves a line to the nearest changed one, the smaller on a tie', () => {
    const { reviewFocus } = verify([], [item('a.ts', 1), item('a.ts', 99), item('deleted.ts', 40)]);
    expect(places(reviewFocus)).toEqual(['a.ts:11', 'a.ts:21', 'deleted.ts:6']);
    const tie = verifyAnswer(
      { summary: 's', risks: [], review_focus: [item('t.ts', 3)] },
      [{ path: 't.ts', patch: '@@ -1,3 +1,5 @@\n a\n+b\n c\n+d\n e' }],
      map,
    );
    expect(places(tie.reviewFocus)).toEqual(['t.ts:2']);
  });

  it('uses the PR file rule for a path that is also a map file', () => {
    expect(places(verify([], [item('shared.ts', 40)]).reviewFocus)).toEqual(['shared.ts:2']);
  });

  it('AC-16: keeps the first of two items that end on the same place', () => {
    const { reviewFocus } = verify([], [item('a.ts', 12, 'first'), item('a.ts', 11, 'second')]);
    expect(reviewFocus).toEqual([{ file: 'a.ts', line: 11, reason: 'first' }]);
  });

  it.each(['', '   ', '\u0000\ud800'])('AC-52: drops an item whose text is %j', (empty) => {
    expect(verify([risk({ title: empty })]).risks).toEqual([]);
    expect(verify([risk({ explanation: empty })]).risks).toEqual([]);
    expect(verify([], [item('a.ts', 11, empty)]).reviewFocus).toEqual([]);
  });

  it('removes unstorable characters and keeps paired ones', () => {
    expect(cleanText(' a\u0000b\udc00\ud83d\ude00 ')).toBe('ab\ud83d\ude00');
    expect(BriefAnswer.safeParse({ summary: '\ud800 ', risks: [], review_focus: [] }).success).toBe(false);
  });

  it('AC-6, NFR-3: orders by severity and cuts to 6 and 8 after the checks', () => {
    const { risks } = verify([
        risk({ file_refs: ['invented.ts'] }),
        ...Array.from({ length: 6 }, (_, i) => risk({ title: `low${i}` })),
        risk({ title: 'medium', severity: 'medium' }),
        risk({ title: 'high', severity: 'high' }),
    ]);
    expect(risks.map((r) => r.title)).toEqual(['high', 'medium', 'low0', 'low1', 'low2', 'low3']);

    const lines = Array.from({ length: 10 }, (_, i) => i + 2);
    const wide = verifyAnswer(
      { summary: 's', risks: [], review_focus: [item('invented.ts', 1), ...lines.map((n) => item('w.ts', n))] },
      [{ path: 'w.ts', patch: `@@ -1 +1,11 @@\n a\n${lines.map(() => '+x').join('\n')}` }],
      map,
    );
    expect(wide.reviewFocus.map((f) => f.line)).toEqual(lines.slice(0, 8));
  });
});
