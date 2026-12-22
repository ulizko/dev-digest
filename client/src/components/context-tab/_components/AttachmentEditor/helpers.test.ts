import { describe, expect, it } from "vitest";
import type { ProjectDocument } from "@devdigest/shared";
import { buildRows } from "./helpers";

const doc = (path: string, extra: Partial<ProjectDocument> = {}): ProjectDocument => ({
  path,
  type: "docs",
  state: "usable",
  tokens: 1,
  agent_count: 0,
  ...extra,
});

describe("buildRows", () => {
  it("lists attached documents in their order, then the others by path, each once", () => {
    const rows = buildRows(
      [doc("docs/a.md"), doc("docs/d.md"), doc("docs/c.md"), doc("docs/b.md")],
      [
        { path: "docs/d.md", state: "usable", tokens: 1 },
        { path: "docs/a.md", state: "usable", tokens: 1 },
      ],
    );
    expect(rows.map((r) => [r.path, r.position])).toEqual([
      ["docs/d.md", 0],
      ["docs/a.md", 1],
      ["docs/b.md", null],
      ["docs/c.md", null],
    ]);
  });

  it("keeps an attachment that is no longer among the documents, with its reason", () => {
    expect(buildRows([], [{ path: "docs/gone.md", state: "unusable", reason: "not_found" }])).toEqual([
      { path: "docs/gone.md", type: undefined, position: 0, reason: "not_found", tokens: undefined },
    ]);
  });

  it("marks an unattached too-large document", () => {
    const [row] = buildRows([doc("docs/huge.md", { state: "too_large", tokens: undefined })], []);
    expect(row).toMatchObject({ position: null, reason: "too_large" });
  });
});
