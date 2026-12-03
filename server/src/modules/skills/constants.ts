import { z } from 'zod';

/** Field limits shared by create, update, import and the import preview. */
export const SKILL_LIMITS = { name: 100, description: 1_000, body: 50_000 } as const;

// The name lands in the prompt as `### <name>`: one line, no control characters.
export const SkillName = z
  .string()
  .trim()
  .min(1)
  .max(SKILL_LIMITS.name)
  .regex(/^[^\p{Cc}\p{Zl}\p{Zp}]+$/u, 'Name must be a single line');
export const SkillDescription = z.string().trim().min(1).max(SKILL_LIMITS.description);
export const SkillBody = z.string().min(1).max(SKILL_LIMITS.body);
