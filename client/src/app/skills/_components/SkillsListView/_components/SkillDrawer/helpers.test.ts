import { describe, it, expect } from "vitest";
import type { SkillDraft } from "../../../../../../lib/hooks/skills";
import { changedFields, isComplete, trimDraft } from "./helpers";

const draft: SkillDraft = {
  name: "edge-cases",
  description: "Use when a diff adds a branch.",
  type: "rubric",
  body: "# Edge cases",
};

describe("trimDraft", () => {
  it("trims every text field and keeps the type", () => {
    expect(trimDraft({ name: " a ", description: " b\n", type: "security", body: "\n c " })).toEqual({
      name: "a",
      description: "b",
      type: "security",
      body: "c",
    });
  });
});

describe("isComplete", () => {
  it("is false when a field holds only spaces", () => {
    expect(isComplete({ ...draft, name: "   " })).toBe(false);
  });

  it("is false when the body is empty", () => {
    expect(isComplete({ ...draft, body: "" })).toBe(false);
  });

  it("is true when every field is filled", () => {
    expect(isComplete(draft)).toBe(true);
  });
});

describe("changedFields", () => {
  it("is empty when only surrounding spaces differ", () => {
    expect(changedFields(draft, { ...draft, name: " edge-cases " })).toEqual({});
  });

  it("leaves an untouched field out even when the stored value has surrounding spaces", () => {
    const stored = { ...draft, body: "# Edge cases\n" };
    expect(changedFields(stored, { ...stored, name: "renamed" })).toEqual({ name: "renamed" });
  });

  it("returns only the changed field, trimmed", () => {
    expect(changedFields(draft, { ...draft, body: " new " })).toEqual({ body: "new" });
  });

  it("includes a changed type", () => {
    expect(changedFields(draft, { ...draft, type: "security" })).toEqual({ type: "security" });
  });
});
