import { describe, it, expect } from 'vitest';
import { historyFiles, newestCommits, toPriorPrs } from '../src/modules/blast/helpers.js';

const ME = { repo: 'o/r', number: 99 };
const pr = (number: number, merged_at: string | null = `2026-12-0${number % 9}T10:00:00Z`, repo = 'o/r') => ({
  repo,
  number,
  title: `PR ${number}`,
  author: `dev${number}`,
  merged_at,
});

describe('historyFiles', () => {
  it('picks files that existed on the base first, then the most churn, up to the cap', () => {
    const files = [
      { path: 'edited.ts', additions: 2, deletions: 1 },
      { path: 'new-big.ts', additions: 400, deletions: 0 },
      { path: 'rewritten.ts', additions: 30, deletions: 10 },
    ];

    expect(historyFiles(files, 2)).toEqual(['rewritten.ts', 'edited.ts']);
  });
});

describe('newestCommits', () => {
  it('sorts the commits of all files by date before capping, and keeps every path of a shared sha', () => {
    const rows = newestCommits(
      [
        { path: 'b.ts', sha: 'old', committed_at: '2026-01-01T00:00:00Z' },
        { path: 'b.ts', sha: 'mid', committed_at: '2026-06-01T00:00:00Z' },
        { path: 'a.ts', sha: 'new', committed_at: '2026-12-01T00:00:00Z' },
        { path: 'b.ts', sha: 'new', committed_at: '2026-12-01T00:00:00Z' },
      ],
      2,
    );

    expect(rows).toEqual([
      { sha: 'new', paths: ['a.ts', 'b.ts'] },
      { sha: 'mid', paths: ['b.ts'] },
    ]);
  });
});

describe('toPriorPrs', () => {
  it('turns introducing PRs into rows with the files they share, newest merge first', () => {
    const out = toPriorPrs(
      [
        { sha: 's1', paths: ['a.ts'] },
        { sha: 's2', paths: ['b.ts'] },
        { sha: 's3', paths: ['a.ts', 'c.ts'] },
      ],
      {
        s1: [pr(4, '2026-12-04T10:00:00Z')],
        s2: [pr(7, '2026-12-07T10:00:00Z')],
        s3: [pr(4, '2026-12-04T10:00:00Z')],
      },
      ME,
      5,
    );

    expect(out.history).toEqual([
      { repo: 'o/r', pr_number: 7, title: 'PR 7', author: 'dev7', merged_at: '2026-12-07T10:00:00Z', files_overlap: ['b.ts'] },
      { repo: 'o/r', pr_number: 4, title: 'PR 4', author: 'dev4', merged_at: '2026-12-04T10:00:00Z', files_overlap: ['a.ts', 'c.ts'] },
    ]);
  });

  it('skips direct pushes, unmerged PRs and the PR being reviewed', () => {
    const out = toPriorPrs(
      [
        { sha: 'push', paths: ['a.ts'] },
        { sha: 'open', paths: ['a.ts'] },
        { sha: 'self', paths: ['a.ts'] },
      ],
      { push: [], open: [pr(5, null)], self: [pr(99)] },
      ME,
      5,
    );

    expect(out.history).toEqual([]);
  });

  it("keeps a PR merged into the fork's parent apart from the same number here", () => {
    const out = toPriorPrs(
      [{ sha: 'up', paths: ['a.ts'] }],
      { up: [pr(99, '2026-06-14T00:00:00Z', 'parent/r')] },
      ME,
      5,
    );

    expect(out.history.map((h) => `${h.repo}#${h.pr_number}`)).toEqual(['parent/r#99']);
  });

  it('keeps only the newest PRs up to the cap', () => {
    const commits = [1, 2, 3, 4].map((n) => ({ sha: `s${n}`, paths: ['a.ts'] }));
    const pulls = Object.fromEntries([1, 2, 3, 4].map((n) => [`s${n}`, [pr(n, `2026-12-0${n}T10:00:00Z`)]]));

    expect(toPriorPrs(commits, pulls, ME, 2).history.map((h) => h.pr_number)).toEqual([4, 3]);
  });
});
