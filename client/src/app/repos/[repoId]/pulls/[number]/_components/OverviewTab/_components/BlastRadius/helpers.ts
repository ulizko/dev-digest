import type { BlastRadiusResponse } from "@devdigest/shared";

export function blastStats(blast: BlastRadiusResponse) {
  return {
    symbols: blast.changed_symbols.length,
    callers: blast.downstream.reduce((n, d) => n + d.callers.length, 0),
    endpoints: [...new Set(blast.downstream.flatMap((d) => d.endpoints_affected))],
    crons: [...new Set(blast.downstream.flatMap((d) => d.crons_affected))],
  };
}
