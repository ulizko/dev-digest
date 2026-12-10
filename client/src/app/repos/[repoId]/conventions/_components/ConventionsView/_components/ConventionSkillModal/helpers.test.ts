import { describe, it, expect } from "vitest";
import type { ConventionCandidate } from "@devdigest/shared";
import { buildSkillBody } from "./helpers";

const c = (id: string, rule: string, path: string): ConventionCandidate => ({
  id,
  rule,
  evidence_path: path,
  evidence_snippet: "x",
  evidence_location: null,
  confidence: 0.9,
  accepted: true,
});

describe("buildSkillBody", () => {
  it("lists each accepted rule with its evidence file, in order", () => {
    expect(buildSkillBody("acme/api", [c("1", "Use named exports", "src/a.ts"), c("2", "No default props", "src/b.tsx")])).toBe(
      "# Conventions in acme/api\n\n- Use named exports (`src/a.ts`)\n- No default props (`src/b.tsx`)\n",
    );
  });
});
