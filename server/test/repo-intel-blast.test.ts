import { describe, it, expect } from 'vitest';
import { RepoIntelService } from '../src/modules/repo-intel/service.js';
import type { IndexStatus } from '../src/modules/repo-intel/types.js';

type Opts = { flag?: boolean; status?: IndexStatus | null; callers?: number };

function build({ flag = true, status = 'full', callers = 0 }: Opts) {
  const codeIndexCalls: string[] = [];
  const container = {
    config: { repoIntelEnabled: flag },
    db: {} as never,
    codeIndex: {
      symbols: async () => {
        codeIndexCalls.push('symbols');
        return [];
      },
      references: async () => {
        codeIndexCalls.push('references');
        return [];
      },
    } as never,
  } as never;
  const svc = new RepoIntelService(container);
  const symbol = (path: string, name: string, line = 1) => ({
    path,
    name,
    kind: 'function',
    line,
    endLine: line + 5,
    exported: true,
    signature: null,
  });
  (svc as unknown as { repo: Record<string, unknown> }).repo = {
    tryGetIndexState: async () => (status ? { status, lastIndexedSha: 'abc' } : null),
    getRepoBasics: async () => ({ id: 'r1', owner: 'o', name: 'n', clonePath: '/tmp/none' }),
    getSymbolRows: async (_repo: string, files: string[]) =>
      files.includes('src/lib/limit.ts')
        ? [symbol('src/lib/limit.ts', 'rateLimit'), symbol('src/lib/limit.ts', 'bucketKey', 20)]
        : files.map((f) => symbol(f, 'handler')),
    getResolvedCallers: async () => [
      ...Array.from({ length: callers }, (_, i) => ({
        fromPath: `src/routes/r${i}.ts`,
        toSymbol: 'rateLimit',
        declFile: 'src/lib/limit.ts',
        line: 3,
        rank: 0.5,
      })),
      { fromPath: 'src/server.ts', toSymbol: 'bucketKey', declFile: 'src/lib/limit.ts', line: 4, rank: 0.1 },
    ],
    getFileFacts: async () => [],
  };
  return { svc, codeIndexCalls };
}

describe('RepoIntel facade — getBlastRadius', () => {
  it('serves a full index as not degraded and keeps the declaring file on each caller', async () => {
    const { svc } = build({ callers: 1 });
    const blast = await svc.getBlastRadius('r1', ['src/lib/limit.ts']);

    expect(blast.degraded).toBe(false);
    expect(blast.callers.every((c) => c.declFile === 'src/lib/limit.ts')).toBe(true);
  });

  it('does not cap the callers across all symbols (the cap is per symbol, downstream)', async () => {
    const { svc } = build({ callers: 25 });
    const blast = await svc.getBlastRadius('r1', ['src/lib/limit.ts']);

    expect(blast.callers).toHaveLength(26);
    expect(blast.callers.some((c) => c.viaSymbol === 'bucketKey')).toBe(true);
  });

  it('marks a partial index as degraded with index_partial, still serving its data', async () => {
    const { svc } = build({ status: 'partial', callers: 2 });
    const blast = await svc.getBlastRadius('r1', ['src/lib/limit.ts']);

    expect(blast.degraded).toBe(true);
    expect(blast.reason).toBe('index_partial');
    expect(blast.callers).toHaveLength(3);
  });

  it('returns flag_off at once when repo-intel is disabled, without parsing the clone', async () => {
    const { svc, codeIndexCalls } = build({ flag: false });
    const blast = await svc.getBlastRadius('r1', ['src/lib/limit.ts']);

    expect(blast).toMatchObject({ changedSymbols: [], callers: [], degraded: true, reason: 'flag_off' });
    expect(codeIndexCalls).toEqual([]);
  });

  it('reports index_failed when the index state says failed', async () => {
    const { svc } = build({ status: 'failed' });
    const blast = await svc.getBlastRadius('r1', ['src/lib/limit.ts']);

    expect(blast.degraded).toBe(true);
    expect(blast.reason).toBe('index_failed');
  });

  it('reports no_data when the repo has never been indexed', async () => {
    const { svc } = build({ status: null });
    const blast = await svc.getBlastRadius('r1', ['src/lib/limit.ts']);

    expect(blast.degraded).toBe(true);
    expect(blast.reason).toBe('no_data');
  });
});
