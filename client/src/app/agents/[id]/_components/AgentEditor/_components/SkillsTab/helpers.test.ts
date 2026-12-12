import { describe, it, expect } from "vitest";
import { moveLink } from "./helpers";

const links = ["a", "b", "c"].map((skill_id) => ({ skill_id, enabled: true }));
const order = (from: number, to: number) => moveLink(links, from, to).map((l) => l.skill_id);

describe("moveLink", () => {
  it("moves onto the next or previous neighbour", () => {
    expect(order(0, 1)).toEqual(["b", "a", "c"]);
    expect(order(1, 0)).toEqual(["b", "a", "c"]);
  });

  it("moves from one end to the other", () => {
    expect(order(0, 2)).toEqual(["b", "c", "a"]);
    expect(order(2, 0)).toEqual(["c", "a", "b"]);
  });

  it("keeps the order when moved onto itself", () => {
    expect(order(1, 1)).toEqual(["a", "b", "c"]);
  });
});
