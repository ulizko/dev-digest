import type { SkillDraft } from "@/lib/hooks/skills";

const TEXT_FIELDS = ["name", "description", "body"] as const;

export const draftOf = ({ name, description, type, body }: SkillDraft): SkillDraft => ({ name, description, type, body });

export function trimDraft(d: SkillDraft): SkillDraft {
  return { ...d, name: d.name.trim(), description: d.description.trim(), body: d.body.trim() };
}

export function isComplete(d: SkillDraft): boolean {
  return TEXT_FIELDS.every((f) => d[f].trim() !== "");
}

export function changedFields(skill: SkillDraft, d: SkillDraft): Partial<SkillDraft> {
  const patch: Partial<SkillDraft> = {};
  for (const f of TEXT_FIELDS) {
    const value = d[f].trim();
    if (d[f] !== skill[f] && value !== skill[f]) patch[f] = value;
  }
  if (d.type !== skill.type) patch.type = d.type;
  return patch;
}
