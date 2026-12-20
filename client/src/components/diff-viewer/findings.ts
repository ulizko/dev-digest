import type { ReactNode } from "react";
import type { FindingRecord, Severity } from "@devdigest/shared";
import { lineKey } from "./comments";

export interface DiffFindingApi {
  byFile: Map<string, FindingRecord[]>;
  show: boolean;
  renderFinding: (f: FindingRecord) => ReactNode;
}

const SEV_RANK: Record<Severity, number> = { CRITICAL: 3, WARNING: 2, SUGGESTION: 1 };

export function findingKey(f: FindingRecord): string | null {
  return lineKey("RIGHT", f.start_line);
}

export function partitionFindings(
  findings: FindingRecord[],
  renderedKeys: Set<string>,
): { matched: Map<string, FindingRecord[]>; outside: FindingRecord[] } {
  const matched = new Map<string, FindingRecord[]>();
  const outside: FindingRecord[] = [];
  for (const f of findings) {
    const key = findingKey(f);
    if (key && renderedKeys.has(key)) {
      const list = matched.get(key) ?? [];
      list.push(f);
      matched.set(key, list);
    } else {
      outside.push(f);
    }
  }
  return { matched, outside };
}

export function topSeverity(findings: FindingRecord[]): Severity | null {
  let top: Severity | null = null;
  for (const f of findings) {
    if (f.dismissed_at) continue;
    if (top === null || SEV_RANK[f.severity] > SEV_RANK[top]) top = f.severity;
  }
  return top;
}
