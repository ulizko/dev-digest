import type { BlastRadiusResponse, CommitPull, DownstreamImpact, PriorPr, PriorPrs } from '@devdigest/shared';
import type { BlastCallerRow, BlastResult } from '../repo-intel/types.js';

export type BlastMap = Omit<BlastRadiusResponse, 'sha'>;

const byRankThenPlace = (a: BlastCallerRow, b: BlastCallerRow) =>
  b.rank - a.rank || a.file.localeCompare(b.file) || a.line - b.line;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;

function summarise(symbolCount: number, downstream: DownstreamImpact[]): string {
  if (downstream.length === 0) {
    return `${plural(symbolCount, 'changed symbol')}, no downstream callers found.`;
  }
  const callers = downstream.reduce((n, d) => n + d.callers.length, 0);
  const endpoints = new Set(downstream.flatMap((d) => d.endpoints_affected)).size;
  const crons = new Set(downstream.flatMap((d) => d.crons_affected)).size;
  return [
    plural(symbolCount, 'changed symbol'),
    plural(callers, 'caller'),
    plural(endpoints, 'endpoint'),
    plural(crons, 'cron'),
  ].join(', ');
}

export function toBlastRadius(result: BlastResult, callersPerSymbol: number): BlastMap {
  const groups = new Map<string, BlastCallerRow[]>();
  for (const c of [...result.callers].sort(byRankThenPlace)) {
    if (c.file === c.declFile) continue;
    const key = `${c.declFile}\0${c.viaSymbol}`;
    const group = groups.get(key);
    if (group) group.push(c);
    else groups.set(key, [c]);
  }

  const facts = result.factsByFile ?? {};
  const ranked = [...groups.values()]
    .map((all) => all.slice(0, callersPerSymbol))
    .sort(
      (a, b) =>
        b[0]!.rank - a[0]!.rank ||
        a[0]!.declFile.localeCompare(b[0]!.declFile) ||
        a[0]!.viaSymbol.localeCompare(b[0]!.viaSymbol),
    );

  const downstream: DownstreamImpact[] = ranked.map((callers) => {
    const mapped = callers.map((c) => ({
      name: c.symbol,
      file: c.file,
      line: c.line,
      endpoints: facts[c.file]?.endpoints ?? [],
      crons: facts[c.file]?.crons ?? [],
    }));
    return {
      symbol: callers[0]!.viaSymbol,
      file: callers[0]!.declFile,
      callers: mapped,
      endpoints_affected: [...new Set(mapped.flatMap((c) => c.endpoints))],
      crons_affected: [...new Set(mapped.flatMap((c) => c.crons))],
    };
  });

  const degraded = result.degraded === true;
  return {
    changed_symbols: result.changedSymbols,
    downstream,
    summary: summarise(result.changedSymbols.length, downstream),
    degraded,
    reason: degraded ? (result.reason ?? 'no_data') : null,
  };
}

export function historyFiles(files: { path: string; additions: number; deletions: number }[], max: number): string[] {
  const existed = (f: { deletions: number }) => (f.deletions > 0 ? 1 : 0);
  return [...files]
    .sort((a, b) => existed(b) - existed(a) || b.additions + b.deletions - (a.additions + a.deletions))
    .slice(0, max)
    .map((f) => f.path);
}

export function newestCommits(
  rows: { path: string; sha: string; committed_at: string }[],
  max: number,
): { sha: string; paths: string[] }[] {
  const bySha = new Map<string, { at: string; paths: string[] }>();
  for (const r of rows) {
    const hit = bySha.get(r.sha);
    if (hit) hit.paths.push(r.path);
    else bySha.set(r.sha, { at: r.committed_at, paths: [r.path] });
  }
  return [...bySha.entries()]
    .sort(([shaA, a], [shaB, b]) => b.at.localeCompare(a.at) || shaA.localeCompare(shaB))
    .slice(0, max)
    .map(([sha, { paths }]) => ({ sha, paths }));
}

export function toPriorPrs(
  commits: { sha: string; paths: string[] }[],
  pullsBySha: Record<string, CommitPull[]>,
  current: { repo: string; number: number },
  max: number,
): PriorPrs {
  const byKey = new Map<string, PriorPr>();
  for (const { sha, paths } of commits) {
    for (const p of pullsBySha[sha] ?? []) {
      if (!p.merged_at || (p.repo === current.repo && p.number === current.number)) continue;
      const key = `${p.repo}#${p.number}`;
      const row = byKey.get(key) ?? {
        repo: p.repo,
        pr_number: p.number,
        title: p.title,
        author: p.author,
        merged_at: p.merged_at,
        files_overlap: [],
      };
      for (const path of paths) if (!row.files_overlap.includes(path)) row.files_overlap.push(path);
      byKey.set(key, row);
    }
  }
  const history = [...byKey.values()]
    .sort((a, b) => b.merged_at.localeCompare(a.merged_at) || b.pr_number - a.pr_number)
    .slice(0, max);
  return { history };
}
