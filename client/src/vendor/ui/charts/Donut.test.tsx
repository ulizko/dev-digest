import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { Donut, toSlices, type DonutSegment } from "./Donut";

afterEach(cleanup);

const segment = (label: string, value: number | null, color: string): DonutSegment => ({
  label,
  value,
  valueLabel: value === null ? "unknown" : `$${value}`,
  color,
});
const sectors = (el: HTMLElement) => [...el.querySelectorAll(".recharts-pie-sector path")].map((p) => p.getAttribute("fill"));
const legend = () => screen.getAllByRole("listitem").map((li) => li.textContent);

describe("Donut", () => {
  it("sizes slices by known amounts only and names every entry", () => {
    const segments = [segment("a", 3, "red"), segment("b", 0.004, "blue"), segment("c", 0, "green"), segment("d", null, "gray")];
    expect(toSlices(segments).map((s) => [s.value, s.color])).toEqual([[3, "red"], [0.004, "blue"]]);
    const { container } = render(<Donut segments={segments} />);
    expect(sectors(container)).toEqual(["red", "blue"]);
    expect(legend()).toEqual(["a$3", "b$0.004", "c$0", "dunknown"]);
  });

  it.each([
    ["unknown", null],
    ["zero", 0],
  ])("draws one neutral ring with the legend when every amount is %s", (_name, value) => {
    const { container } = render(<Donut segments={[segment("a", value, "red"), segment("b", value, "blue")]} />);
    expect(sectors(container)).toEqual(["var(--border)"]);
    expect(legend()).toHaveLength(2);
  });

  it("is no nameless tab stop", () => {
    const { container } = render(<Donut segments={[segment("a", 1, "red")]} />);
    expect(container.querySelector('[tabindex="0"]')).toBeNull();
  });
});
