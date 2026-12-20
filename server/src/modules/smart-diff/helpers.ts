import { CLASSIFY_RULES, type SmartDiffRoleName } from './constants.js';

export function classifyFile(path: string): SmartDiffRoleName {
  const rule = CLASSIFY_RULES.find((r) => r.patterns.some((p) => p.test(path)));
  return rule?.role ?? 'core';
}
