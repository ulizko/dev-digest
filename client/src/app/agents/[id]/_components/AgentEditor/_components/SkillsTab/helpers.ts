import type { SkillLinkInput } from "../../../../../../../lib/hooks/skills";

export function moveLink(links: SkillLinkInput[], index: number, delta: -1 | 1): SkillLinkInput[] {
  const next = [...links];
  const [moved] = next.splice(index, 1);
  next.splice(index + delta, 0, moved!);
  return next;
}

export const toggleLink = (links: SkillLinkInput[], skillId: string): SkillLinkInput[] =>
  links.map((l) => (l.skill_id === skillId ? { ...l, enabled: !l.enabled } : l));

export const removeLink = (links: SkillLinkInput[], skillId: string): SkillLinkInput[] =>
  links.filter((l) => l.skill_id !== skillId);

export const appendLinks = (links: SkillLinkInput[], skillIds: string[]): SkillLinkInput[] => [
  ...links,
  ...skillIds.map((skill_id) => ({ skill_id, enabled: true })),
];
