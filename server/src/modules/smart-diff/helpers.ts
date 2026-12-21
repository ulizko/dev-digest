import type { SmartDiff, SmartDiffRole } from '@devdigest/shared';
import { CLASSIFY_RULES, SMART_DIFF_ROLE_ORDER } from './constants.js';
import type { SmartDiffFileRow, SmartDiffFindingRow } from './repository.js';

export function classifyFile(path: string): SmartDiffRole {
  const rule = CLASSIFY_RULES.find((r) => r.patterns.some((p) => p.test(path)));
  return rule?.role ?? 'core';
}

export function buildSmartDiff(files: SmartDiffFileRow[], findings: SmartDiffFindingRow[]): SmartDiff {
  const linesByFile = new Map<string, Set<number>>();
  for (const f of findings) {
    if (f.dismissedAt) continue;
    const lines = linesByFile.get(f.file) ?? new Set<number>();
    lines.add(f.startLine);
    linesByFile.set(f.file, lines);
  }

  const byRole = new Map<SmartDiffRole, SmartDiff['groups'][number]['files']>();
  for (const file of files) {
    const role = classifyFile(file.path);
    const list = byRole.get(role) ?? [];
    list.push({
      path: file.path,
      additions: file.additions,
      deletions: file.deletions,
      finding_lines: [...(linesByFile.get(file.path) ?? [])].sort((a, b) => a - b),
    });
    byRole.set(role, list);
  }

  const groups = SMART_DIFF_ROLE_ORDER.filter((role) => byRole.has(role)).map((role) => ({
    role,
    files: byRole.get(role)!.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0)),
  }));

  return {
    groups,
    split_suggestion: {
      too_big: false,
      total_lines: files.reduce((n, f) => n + f.additions + f.deletions, 0),
      proposed_splits: [],
    },
  };
}
