import { expect, it } from "vitest";
import { toSegments } from "./helpers";

it("keeps the real amounts for the slices, highest first and unknown last (AC-19)", () => {
  const entries = [
    { label: "small", cost: 0.004 },
    { label: "unknown", cost: null },
    { label: "free", cost: 0 },
    { label: "large", cost: 8.736 },
  ];
  expect(toSegments(entries, String).map(({ label, value, valueLabel }) => [label, value, valueLabel])).toEqual([
    ["large", 8.736, "8.736"],
    ["small", 0.004, "0.004"],
    ["free", 0, "0"],
    ["unknown", null, "null"],
  ]);
});
