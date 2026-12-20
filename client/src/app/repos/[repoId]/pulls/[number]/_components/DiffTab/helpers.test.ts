import { describe, it, expect } from "vitest";
import type { PrFile, SmartDiffResponse } from "@devdigest/shared";
import { orderedGroups } from "./helpers";

const file = (path: string): PrFile => ({ path, additions: 1, deletions: 0, patch: null });
const entry = (path: string) => ({ path, additions: 1, deletions: 0, finding_lines: [] });
const smart = (groups: SmartDiffResponse["groups"]): SmartDiffResponse => ({
  groups,
  split_suggestion: { too_big: false, total_lines: 0, proposed_splits: [] },
});

describe("orderedGroups", () => {
  it("keeps the server group order and the server path order inside a group", () => {
    const files = [file("b.ts"), file("a.ts"), file("README.md")];
    const groups = orderedGroups(
      smart([
        { role: "core", files: [entry("a.ts"), entry("b.ts")] },
        { role: "docs", files: [entry("README.md")] },
      ]),
      files,
    );
    expect(groups.map((g) => g.role)).toEqual(["core", "docs"]);
    expect(groups[0]!.files.map((f) => f.path)).toEqual(["a.ts", "b.ts"]);
  });

  it("skips server paths that are not in pr.files", () => {
    const groups = orderedGroups(smart([{ role: "core", files: [entry("a.ts"), entry("ghost.ts")] }]), [file("a.ts")]);
    expect(groups[0]!.files.map((f) => f.path)).toEqual(["a.ts"]);
  });

  it("appends files missing from every group to core", () => {
    const groups = orderedGroups(
      smart([
        { role: "core", files: [entry("a.ts")] },
        { role: "tests", files: [entry("a.test.ts")] },
      ]),
      [file("a.ts"), file("a.test.ts"), file("new.ts")],
    );
    expect(groups[0]!.files.map((f) => f.path)).toEqual(["a.ts", "new.ts"]);
  });

  it("creates a core group when the server returned none for it", () => {
    const groups = orderedGroups(smart([{ role: "docs", files: [entry("README.md")] }]), [file("README.md"), file("x.ts")]);
    expect(groups.map((g) => g.role)).toEqual(["core", "docs"]);
  });
});
