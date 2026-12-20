import type { PrFile, SmartDiffResponse } from "@devdigest/shared";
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
