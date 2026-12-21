import { describe, it, expect } from "vitest";
import type { FindingRecord, PrFile, ReviewRecord, SmartDiffResponse } from "@devdigest/shared";
import { orderedGroups, latestReviewFindings, hasReview, findingsByFile, filesWithFindings } from "./helpers";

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

const finding = (id: string, file: string, over: Partial<FindingRecord> = {}): FindingRecord =>
  ({ id, file, severity: "WARNING", start_line: 1, dismissed_at: null, ...over }) as FindingRecord;
const review = (id: string, agent_id: string | null, findings: FindingRecord[], kind: "review" | "summary" = "review") =>
  ({ id, agent_id, kind, findings }) as ReviewRecord;

describe("latestReviewFindings", () => {
  it("takes the first review per agent and ignores summaries", () => {
    const reviews = [
      review("r3", "a", [finding("new", "x.ts")]),
      review("r2", "b", [finding("b1", "y.ts")]),
      review("r1", "a", [finding("old", "x.ts")]),
      review("s1", "c", [finding("sum", "z.ts")], "summary"),
    ];
    expect(latestReviewFindings(reviews).map((f) => f.id)).toEqual(["new", "b1"]);
  });

  it("treats a null agent as one agent", () => {
    const reviews = [review("r2", null, [finding("n", "x.ts")]), review("r1", null, [finding("o", "x.ts")])];
    expect(latestReviewFindings(reviews).map((f) => f.id)).toEqual(["n"]);
  });
});

describe("hasReview", () => {
  it("is false with no reviews or only summaries, true for a zero-finding review", () => {
    expect(hasReview([])).toBe(false);
    expect(hasReview([review("s", "a", [], "summary")])).toBe(false);
    expect(hasReview([review("r", "a", [])])).toBe(true);
  });
});

describe("filesWithFindings", () => {
  it("counts files with at least one non-dismissed finding", () => {
    const byFile = findingsByFile([
      finding("1", "a.ts"),
      finding("2", "a.ts"),
      finding("3", "b.ts", { dismissed_at: "2026-01-01" }),
    ]);
    expect(filesWithFindings([file("a.ts"), file("b.ts"), file("c.ts")], byFile)).toBe(1);
  });
});
