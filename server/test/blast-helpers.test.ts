import { describe, it, expect } from 'vitest';
import { toBlastRadius } from '../src/modules/blast/helpers.js';
import type { BlastCallerRow, BlastResult } from '../src/modules/repo-intel/types.js';

const caller = (over: Partial<BlastCallerRow>): BlastCallerRow => ({
  file: 'src/routes/a.ts',
  symbol: 'handler',
  viaSymbol: 'rateLimit',
  declFile: 'src/lib/limit.ts',
  line: 10,
  rank: 0.5,
  ...over,
});

const result = (over: Partial<BlastResult>): BlastResult => ({
  changedSymbols: [
    { file: 'src/lib/limit.ts', name: 'rateLimit', kind: 'function' },
    { file: 'src/lib/limit.ts', name: 'bucketKey', kind: 'function' },
  ],
  callers: [],
  impactedEndpoints: [],
  degraded: false,
  ...over,
});

describe('toBlastRadius', () => {
  it('groups the flat callers into downstream entries per changed symbol', () => {
    const out = toBlastRadius(
      result({
        callers: [
          caller({ file: 'src/routes/a.ts', symbol: 'getItems', line: 23 }),
          caller({ file: 'src/server.ts', symbol: 'app', line: 88, viaSymbol: 'bucketKey', rank: 0.1 }),
          caller({ file: 'src/routes/b.ts', symbol: 'postHook', line: 45 }),
        ],
      }),
      20,
    );

    expect(out.downstream.map((d) => [d.symbol, d.file, d.callers.length])).toEqual([
      ['rateLimit', 'src/lib/limit.ts', 2],
      ['bucketKey', 'src/lib/limit.ts', 1],
    ]);
    expect(out.downstream[0]!.callers[0]).toMatchObject({ name: 'getItems', file: 'src/routes/a.ts', line: 23 });
    expect(out.changed_symbols).toHaveLength(2);
  });

  it('keeps same-named symbols from different files apart', () => {
    const out = toBlastRadius(
      result({
        changedSymbols: [
          { file: 'src/a/save.ts', name: 'save', kind: 'function' },
          { file: 'src/b/save.ts', name: 'save', kind: 'function' },
        ],
        callers: [
          caller({ viaSymbol: 'save', declFile: 'src/a/save.ts', file: 'src/x.ts' }),
          caller({ viaSymbol: 'save', declFile: 'src/b/save.ts', file: 'src/y.ts' }),
        ],
      }),
      20,
    );

    expect(out.downstream.map((d) => [d.file, d.callers.map((c) => c.file)])).toEqual([
      ['src/a/save.ts', ['src/x.ts']],
      ['src/b/save.ts', ['src/y.ts']],
    ]);
  });

  it('drops references from the file that declares the symbol, but keeps another changed file', () => {
    const out = toBlastRadius(
      result({
        changedSymbols: [
          { file: 'src/lib/limit.ts', name: 'rateLimit', kind: 'function' },
          { file: 'src/lib/other.ts', name: 'useLimit', kind: 'function' },
        ],
        callers: [
          caller({ file: 'src/lib/limit.ts', symbol: 'wrapper' }),
          caller({ file: 'src/lib/other.ts', symbol: 'useLimit' }),
        ],
      }),
      20,
    );

    expect(out.downstream[0]!.callers.map((c) => c.file)).toEqual(['src/lib/other.ts']);
  });

  it('caps the callers of each symbol, not the total', () => {
    const many = (via: string) =>
      Array.from({ length: 5 }, (_, i) => caller({ viaSymbol: via, file: `src/${via}/${i}.ts` }));
    const out = toBlastRadius(result({ callers: [...many('rateLimit'), ...many('bucketKey')] }), 3);

    expect(out.downstream.map((d) => d.callers.length)).toEqual([3, 3]);
  });

  it("attributes endpoints and crons from each group's own caller files", () => {
    const out = toBlastRadius(
      result({
        callers: [
          caller({ file: 'src/routes/a.ts' }),
          caller({ file: 'src/routes/b.ts' }),
          caller({ file: 'src/jobs/reset.ts', viaSymbol: 'bucketKey', rank: 0.1 }),
        ],
        factsByFile: {
          'src/routes/a.ts': { endpoints: ['GET /items', 'GET /health'], crons: [] },
          'src/routes/b.ts': { endpoints: ['GET /items', 'POST /hooks'], crons: [] },
          'src/jobs/reset.ts': { endpoints: [], crons: ['0 * * * *'] },
        },
      }),
      20,
    );

    const [rateLimit, bucketKey] = out.downstream;
    expect(rateLimit!.endpoints_affected).toEqual(['GET /items', 'GET /health', 'POST /hooks']);
    expect(rateLimit!.crons_affected).toEqual([]);
    expect(bucketKey!.endpoints_affected).toEqual([]);
    expect(bucketKey!.crons_affected).toEqual(['0 * * * *']);
  });

  it("gives each caller the endpoints and crons registered in its own file", () => {
    const out = toBlastRadius(
      result({
        callers: [caller({ file: 'src/routes/a.ts' }), caller({ file: 'src/lib/plain.ts', symbol: 'helper' })],
        factsByFile: { 'src/routes/a.ts': { endpoints: ['GET /items'], crons: ['0 * * * *'] } },
      }),
      20,
    );

    expect(out.downstream[0]!.callers).toEqual([
      { name: 'helper', file: 'src/lib/plain.ts', line: 10, endpoints: [], crons: [] },
      { name: 'handler', file: 'src/routes/a.ts', line: 10, endpoints: ['GET /items'], crons: ['0 * * * *'] },
    ]);
  });

  it('orders callers and groups by rank, with file and line breaking ties', () => {
    const out = toBlastRadius(
      result({
        callers: [
          caller({ file: 'src/z.ts', line: 1, rank: 0.2 }),
          caller({ file: 'src/b.ts', line: 9, rank: 0.2 }),
          caller({ file: 'src/b.ts', line: 3, rank: 0.2, symbol: 'other' }),
          caller({ file: 'src/top.ts', line: 1, rank: 0.9, viaSymbol: 'bucketKey' }),
        ],
      }),
      20,
    );

    expect(out.downstream.map((d) => d.symbol)).toEqual(['bucketKey', 'rateLimit']);
    expect(out.downstream[1]!.callers.map((c) => `${c.file}:${c.line}`)).toEqual([
      'src/b.ts:3',
      'src/b.ts:9',
      'src/z.ts:1',
    ]);
  });

  it('summarises the counts without a model', () => {
    const out = toBlastRadius(
      result({
        callers: [
          caller({ file: 'src/routes/a.ts' }),
          caller({ file: 'src/jobs/reset.ts', viaSymbol: 'bucketKey' }),
          caller({ file: 'src/routes/a.ts', viaSymbol: 'bucketKey', symbol: 'other' }),
        ],
        factsByFile: {
          'src/routes/a.ts': { endpoints: ['GET /items'], crons: [] },
          'src/jobs/reset.ts': { endpoints: [], crons: ['0 * * * *'] },
        },
      }),
      20,
    );

    expect(out.summary).toBe('2 changed symbols, 3 callers, 1 endpoint, 1 cron');
  });

  it('says plainly when nothing calls the changed symbols', () => {
    const out = toBlastRadius(result({}), 20);

    expect(out.downstream).toEqual([]);
    expect(out.summary).toBe('2 changed symbols, no downstream callers found.');
  });

  it('passes degraded and its reason through, with empty facts when the index has none', () => {
    const out = toBlastRadius(
      result({ callers: [caller({})], degraded: true, reason: 'no_data', factsByFile: undefined }),
      20,
    );

    expect(out.degraded).toBe(true);
    expect(out.reason).toBe('no_data');
    expect(out.downstream[0]!.endpoints_affected).toEqual([]);
  });

  it('reports a healthy result as not degraded with no reason', () => {
    const out = toBlastRadius(result({}), 20);

    expect(out.degraded).toBe(false);
    expect(out.reason).toBeNull();
  });
});
