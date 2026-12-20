import type { SmartDiffRole } from '@devdigest/shared';
import { CLASSIFY_RULES } from './constants.js';

export function classifyFile(path: string): SmartDiffRole {
  const rule = CLASSIFY_RULES.find((r) => r.patterns.some((p) => p.test(path)));
  return rule?.role ?? 'core';
}
