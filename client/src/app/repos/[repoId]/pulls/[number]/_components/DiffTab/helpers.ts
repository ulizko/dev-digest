import type { FindingRecord, PrFile, ReviewRecord, SmartDiffResponse } from "@devdigest/shared";
import type { Role } from "./constants";

export function orderedGroups(smartDiff: SmartDiffResponse, prFiles: PrFile[]): { role: Role; files: PrFile[] }[] {
  const byPath = new Map(prFiles.map((f) => [f.path, f]));
  const placed = new Set<string>();
  const groups = smartDiff.groups.map((g) => {
    const files: PrFile[] = [];
    for (const { path } of g.files) {
      const file = byPath.get(path);
      if (file && !placed.has(path)) {
        files.push(file);
        placed.add(path);
      }
    }
    return { role: g.role as Role, files };
  });
  const leftovers = prFiles.filter((f) => !placed.has(f.path));
  if (leftovers.length > 0) {
    const core = groups.find((g) => g.role === "core");
    if (core) core.files.push(...leftovers);
    else groups.unshift({ role: "core", files: leftovers });
  }
  return groups.filter((g) => g.files.length > 0);
}

export function latestReviewFindings(reviews: ReviewRecord[]): FindingRecord[] {
  const seen = new Set<string>();
  const findings: FindingRecord[] = [];
  for (const r of reviews) {
    if (r.kind !== "review") continue;
    const agent = r.agent_id ?? "";
    if (seen.has(agent)) continue;
    seen.add(agent);
    findings.push(...r.findings);
  }
  return findings;
}

export function hasReview(reviews: ReviewRecord[]): boolean {
  return reviews.some((r) => r.kind === "review");
}

export function findingsByFile(findings: FindingRecord[]): Map<string, FindingRecord[]> {
  const byFile = new Map<string, FindingRecord[]>();
  for (const f of findings) {
    const list = byFile.get(f.file) ?? [];
    list.push(f);
    byFile.set(f.file, list);
  }
  return byFile;
}

export function filesWithFindings(files: PrFile[], byFile: Map<string, FindingRecord[]>): number {
  return files.filter((f) => byFile.get(f.path)?.some((x) => !x.dismissed_at)).length;
}
