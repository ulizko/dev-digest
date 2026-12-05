import type { SkillDraft } from "../../../../../../lib/hooks/skills";

export const SKILL_TYPES = ["rubric", "convention", "security", "custom"] as const;

export const EMPTY_DRAFT: SkillDraft = { name: "", description: "", type: "custom", body: "" };
