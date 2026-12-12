import type { Skill, SkillSource } from "@devdigest/shared";

const IMPORTED: readonly SkillSource[] = ["imported_file", "imported_url", "community"];

/** An imported skill stays "unvetted" until someone enables it. */
export const isUnvetted = (skill: Pick<Skill, "source" | "enabled">): boolean =>
  !skill.enabled && IMPORTED.includes(skill.source);
