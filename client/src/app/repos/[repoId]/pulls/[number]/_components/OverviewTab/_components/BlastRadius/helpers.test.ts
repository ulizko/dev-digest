import { describe, it, expect } from "vitest";
import type { DownstreamImpact } from "@devdigest/shared";
import { layoutGraph } from "./helpers";

const caller = (name: string, extra: Partial<DownstreamImpact["callers"][number]> = {}) => ({
  name,
  file: `src/${name}.ts`,
  line: 1,
  ...extra,
});
const entry = (callers: DownstreamImpact["callers"]): DownstreamImpact => ({
  symbol: "rateLimit",
  file: "src/rl.ts",
  callers,
  endpoints_affected: [],
  crons_affected: [],
});
const ids = (l: ReturnType<typeof layoutGraph>, kind: string) => l.nodes.filter((n) => n.kind === kind);

describe("layoutGraph", () => {
  it("puts symbol, callers and leaves in three columns and links them", () => {
    const l = layoutGraph(entry([caller("a", { endpoints: ["GET /a"], crons: ["nightly"] }), caller("b")]), 8);
    const x = (kind: string) => ids(l, kind)[0]!.x;
    expect(x("symbol")).toBeLessThan(x("caller"));
    expect(x("caller")).toBeLessThan(x("endpoint"));
    expect(x("endpoint")).toBe(x("cron"));
    expect(l.edges).toEqual([
      { from: "symbol", to: "caller:0" },
      { from: "symbol", to: "caller:1" },
      { from: "caller:0", to: "leaf:0" },
      { from: "caller:0", to: "leaf:1" },
    ]);
    expect(l.height).toBe(2 * 44);
  });

  it("dedupes callers by file and name", () => {
    const l = layoutGraph(entry([caller("a"), caller("a", { line: 9 }), caller("a", { file: "src/other.ts" })]), 8);
    expect(ids(l, "caller")).toHaveLength(2);
  });

  it("dedupes shared endpoints across callers", () => {
    const l = layoutGraph(entry([caller("a", { endpoints: ["GET /x"] }), caller("b", { endpoints: ["GET /x"] })]), 8);
    expect(ids(l, "endpoint")).toHaveLength(1);
    expect(l.edges.filter((e) => e.to === "leaf:0")).toHaveLength(2);
  });

  it("collapses extra callers into +N more", () => {
    const l = layoutGraph(entry(["a", "b", "c", "d"].map((n) => caller(n))), 2);
    expect(ids(l, "caller")).toHaveLength(2);
    expect(ids(l, "more").map((n) => n.label)).toEqual(["+2 more"]);
    expect(l.edges).toContainEqual({ from: "symbol", to: "callers:more" });
  });

  it("redirects edges to hidden leaves into +N more, once", () => {
    const l = layoutGraph(entry([caller("a", { endpoints: ["e1", "e2", "e3"], crons: ["c1"] })]), 2);
    expect(ids(l, "endpoint")).toHaveLength(2);
    expect(ids(l, "more").map((n) => n.label)).toEqual(["+2 more"]);
    expect(l.edges.filter((e) => e.to === "leaves:more")).toHaveLength(1);
  });

  it("keeps the leaves of hidden callers and links them from the callers' +N more", () => {
    const l = layoutGraph(entry([caller("a"), caller("b"), caller("c", { endpoints: ["GET /c"], crons: ["nightly"] })]), 2);

    expect(ids(l, "endpoint").map((n) => n.label)).toEqual(["GET /c"]);
    expect(ids(l, "cron").map((n) => n.label)).toEqual(["nightly"]);
    expect(l.edges).toContainEqual({ from: "callers:more", to: "leaf:0" });
    expect(l.edges).toContainEqual({ from: "callers:more", to: "leaf:1" });
  });

  it("cuts long labels and keeps the full one", () => {
    const long = "GET /api/public/very/long/path/here";
    const l = layoutGraph(entry([caller("a", { endpoints: [long] })]), 8);
    const n = ids(l, "endpoint")[0]!;
    expect(n.label).toHaveLength(24);
    expect(n.label.endsWith("…")).toBe(true);
    expect(n.fullLabel).toBe(long);
  });
});
