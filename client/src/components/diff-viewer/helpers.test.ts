import { describe, it, expect } from "vitest";
import { parsePatch, targetRowIndex } from "./helpers";

describe("diff-viewer helpers", () => {
  it("does not count the no-newline marker as a line", () => {
    const lines = parsePatch("@@ -1,1 +1,2 @@\n-a\n\\ No newline at end of file\n+a\n+b");
    expect(lines.map((l) => l.text)).toEqual(["@@ -1,1 +1,2 @@", "a", "a", "b"]);
    expect(lines[3]!.newNo).toBe(2);
  });

  it("matches the new side when a deleted row has the same number", () => {
    const lines = parsePatch("@@ -2,1 +2,1 @@\n-old\n+new");
    expect(lines[targetRowIndex(lines, 2)]!.text).toBe("new");
  });

  it("matches the old number of a deleted row in a delete-only file, and nothing otherwise", () => {
    const lines = parsePatch("@@ -4,3 +3,1 @@\n stay\n-five\n-six");
    expect(lines[targetRowIndex(lines, 5)]!.text).toBe("five");
    expect(targetRowIndex(lines, 4)).toBe(-1);
    expect(targetRowIndex(lines, undefined)).toBe(-1);
  });
});
