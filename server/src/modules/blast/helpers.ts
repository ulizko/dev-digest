import type { BlastRadiusResponse, DownstreamImpact } from '@devdigest/shared';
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
    const files = [...new Set(callers.map((c) => c.file))];
    return {
      symbol: callers[0]!.viaSymbol,
      file: callers[0]!.declFile,
      callers: callers.map((c) => ({ name: c.symbol, file: c.file, line: c.line })),
      endpoints_affected: [...new Set(files.flatMap((f) => facts[f]?.endpoints ?? []))],
      crons_affected: [...new Set(files.flatMap((f) => facts[f]?.crons ?? []))],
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
