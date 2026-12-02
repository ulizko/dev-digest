import type { SkillDraft } from "../../../../../../lib/hooks/skills";

const TEXT_FIELDS = ["name", "description", "body"] as const;

export function trimDraft(d: SkillDraft): SkillDraft {
  return { ...d, name: d.name.trim(), description: d.description.trim(), body: d.body.trim() };
}

export function isComplete(d: SkillDraft): boolean {
  return TEXT_FIELDS.every((f) => d[f].trim() !== "");
}

export function changedFields(skill: SkillDraft, d: SkillDraft): Partial<SkillDraft> {
  const next = trimDraft(d);
  const patch: Partial<SkillDraft> = {};
  for (const f of TEXT_FIELDS) if (next[f] !== skill[f]) patch[f] = next[f];
  if (next.type !== skill.type) patch.type = next.type;
  return patch;
}
