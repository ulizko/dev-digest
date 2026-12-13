import { describe, it, expect } from "vitest";
import { lineDiff } from "./helpers";

const show = (before: string, after: string) =>
  lineDiff(before, after).map((l) => ({ same: " ", add: "+", del: "-" })[l.kind] + l.text);

describe("lineDiff", () => {
  it("keeps identical texts as context", () => {
    expect(show("a\nb", "a\nb")).toEqual([" a", " b"]);
  });

  it("marks added and removed lines", () => {
    expect(show("a\nb", "a\nb\nc")).toEqual([" a", " b", "+c"]);
    expect(show("a\nb\nc", "a\nc")).toEqual([" a", "-b", " c"]);
  });

  it("shows a changed middle line as a removal then an addition", () => {
    expect(show("a\nold\nz", "a\nnew\nz")).toEqual([" a", "-old", "+new", " z"]);
  });

  it("handles an empty side", () => {
    expect(show("", "a\nb")).toEqual(["+a", "+b"]);
    expect(show("a", "")).toEqual(["-a"]);
    expect(show("", "")).toEqual([]);
  });

  it("stays fast on bodies at the 50 000-char limit", () => {
    const before = Array.from({ length: 25_000 }, (_, i) => `${i % 10}`).join("\n");
    const after = Array.from({ length: 25_000 }, (_, i) => `${(i + 1) % 10}`).join("\n");
    const started = performance.now();
    const diff = lineDiff(`head\n${before}\ntail`, `head\n${after}\ntail`);
    expect(performance.now() - started).toBeLessThan(1_000);
    expect(diff[0]).toEqual({ kind: "same", text: "head" });
    expect(diff.at(-1)).toEqual({ kind: "same", text: "tail" });
    expect(diff.filter((l) => l.kind === "del")).toHaveLength(25_000);
  });
});
