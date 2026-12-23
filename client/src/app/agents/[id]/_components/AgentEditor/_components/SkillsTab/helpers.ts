import type { SkillLinkInput } from "../../../../../../../lib/hooks/skills";

export const toggleLink = (links: SkillLinkInput[], skillId: string): SkillLinkInput[] =>
  links.map((l) => (l.skill_id === skillId ? { ...l, enabled: !l.enabled } : l));

export const removeLink = (links: SkillLinkInput[], skillId: string): SkillLinkInput[] =>
  links.filter((l) => l.skill_id !== skillId);

export const appendLinks = (links: SkillLinkInput[], skillIds: string[]): SkillLinkInput[] => [
  ...links,
  ...skillIds.map((skill_id) => ({ skill_id, enabled: true })),
];
