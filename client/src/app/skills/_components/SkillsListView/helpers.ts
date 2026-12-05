import type { Skill, SkillSource } from "@devdigest/shared";

const IMPORTED: readonly SkillSource[] = ["imported_file", "imported_url", "community"];

/** An imported skill stays "unvetted" until someone enables it. */
export const isUnvetted = (skill: Pick<Skill, "source" | "enabled">): boolean =>
  !skill.enabled && IMPORTED.includes(skill.source);

/** File contents as plain base64 (the data-URL prefix stripped). */
export const readAsBase64 = (file: File): Promise<string> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ""));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
