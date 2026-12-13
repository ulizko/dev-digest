import type { ConventionCandidate } from "@devdigest/shared";

export function buildSkillBody(fullName: string, accepted: ConventionCandidate[]): string {
  const lines = accepted.map((c) => `- ${c.rule} (\`${c.evidence_path}\`)`);
  return `# Conventions in ${fullName}\n\n${lines.join("\n")}\n`;
}
