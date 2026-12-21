import { describe, it, expect } from "vitest";
import type { FindingRecord } from "@devdigest/shared";
import { findingKey, partitionFindings, topSeverity } from "./findings";

const f = (over: Partial<FindingRecord>): FindingRecord =>
  ({ id: "f", severity: "WARNING", start_line: 3, dismissed_at: null, ...over }) as FindingRecord;

describe("findings helpers", () => {
  it("keys on the RIGHT line", () => {
    expect(findingKey(f({ start_line: 7 }))).toBe("RIGHT:7");
  });

  it("splits matched from outside the patch", () => {
    const inside = f({ id: "a", start_line: 3 });
    const off = f({ id: "b", start_line: 99 });
    const { matched, outside } = partitionFindings([inside, off], new Set(["RIGHT:3"]));
    expect(matched.get("RIGHT:3")).toEqual([inside]);
    expect(outside).toEqual([off]);
  });

  it("takes the top severity over non-dismissed findings only", () => {
    expect(topSeverity([f({ severity: "SUGGESTION" }), f({ severity: "CRITICAL" })])).toBe("CRITICAL");
    expect(topSeverity([f({ severity: "CRITICAL", dismissed_at: "2026-01-01" }), f({ severity: "SUGGESTION" })])).toBe(
      "SUGGESTION",
    );
    expect(topSeverity([f({ dismissed_at: "2026-01-01" })])).toBeNull();
    expect(topSeverity([])).toBeNull();
  });
});
