import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { RipgrepCodeIndex } from '../src/adapters/codeindex/ripgrep.js';
import { RepoIntelService } from '../src/modules/repo-intel/service.js';

const files = {
  'limit.ts': 'export function take() {\n  return refill();\n}\nexport function refill() {\n  return 1;\n}\n',
  'other.ts': 'export function take() {\n  return 2;\n}\n',
  'routes.ts': "export function register(app) {\n  app.get('/limit', () => take());\n}\n",
  'job.ts': 'export function run() {\n  refill();\n}\n',
};

let clone: string;
beforeAll(async () => {
  clone = await mkdtemp(join(tmpdir(), 'blast-unindexed-'));
  for (const [name, text] of Object.entries(files)) await writeFile(join(clone, name), text);
});
afterAll(() => rm(clone, { recursive: true }));

function build() {
  const codeIndex = new RipgrepCodeIndex({ clonePathFor: () => clone });
  const references = vi.spyOn(codeIndex, 'references');
  const svc = new RepoIntelService({ config: { repoIntelEnabled: true }, db: {}, codeIndex } as never);
  (svc as unknown as { repo: Record<string, unknown> }).repo = {
    tryGetIndexState: async () => null,
    getRepoBasics: async () => ({ id: 'r1', owner: 'o', name: 'n', clonePath: clone }),
    getFileRankFor: async () => [],
  };
  return { svc, references };
}

describe('RepoIntel facade without an index', () => {
  it('finds the callers of every changed symbol in one read of the clone', async () => {
    const { svc, references } = build();
    const blast = await svc.getBlastRadius('r1', ['limit.ts', 'other.ts']);

    expect(references).toHaveBeenCalledTimes(1);
    expect(references.mock.calls[0]![1]).toEqual(['take', 'refill']);
    expect(blast.callers.map((c) => `${c.declFile} ${c.viaSymbol} <- ${c.file}:${c.line}`).sort()).toEqual([
      'limit.ts refill <- job.ts:2',
      'limit.ts take <- routes.ts:2',
    ]);
    expect(blast.impactedEndpoints).toEqual(['GET /limit']);
    expect(blast.degraded).toBe(true);
  });

  it('keeps the changed symbols when the search fails', async () => {
    const { svc, references } = build();
    references.mockRejectedValue(new Error('no clone'));
    const blast = await svc.getBlastRadius('r1', ['limit.ts']);

    expect(blast.changedSymbols.map((s) => s.name)).toEqual(['take', 'refill']);
    expect(blast.callers).toEqual([]);
  });

  it('reads the clone once for caller signatures', async () => {
    const { svc, references } = build();
    const rows = await svc.getCallerSignatures('r1', ['limit.ts']);

    expect(references).toHaveBeenCalledTimes(1);
    expect(rows.map((r) => r.file).sort()).toEqual(['job.ts', 'routes.ts']);
  });
});
