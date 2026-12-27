/* Donut — ring chart with a legend, on Recharts. */
import React from "react";
import { PieChart, Pie, Cell } from "recharts";

export interface DonutSegment {
  label: string;
  /** null = unknown: named in the legend, without a slice. */
  value: number | null;
  /** The formatted, translated value. */
  valueLabel: string;
  color: string;
}

/** Slices for the amounts above 0; one neutral ring when there are none. */
export function toSlices(segments: DonutSegment[]): { value: number; color: string }[] {
  const slices = segments.flatMap(({ value, color }) => (value ? [{ value, color }] : []));
  return slices.length > 0 ? slices : [{ value: 1, color: "var(--border)" }];
}

export function Donut({
  segments,
  size = 130,
  stroke = 22,
}: {
  segments: DonutSegment[];
  size?: number;
  stroke?: number;
}) {
  const slices = toSlices(segments);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 20 }}>
      <div aria-hidden style={{ flexShrink: 0 }}>
        <PieChart width={size} height={size} accessibilityLayer={false}>
          <Pie
            data={slices}
            dataKey="value"
            cx="50%"
            cy="50%"
            innerRadius={(size - stroke) / 2 - stroke / 2}
            outerRadius={(size - stroke) / 2 + stroke / 2}
            startAngle={90}
            endAngle={-270}
            isAnimationActive={false}
            rootTabIndex={-1}
            stroke={slices.length > 1 ? "var(--bg-elevated)" : "none"}
            strokeWidth={2}
          >
            {slices.map((s, i) => (
              <Cell key={i} fill={s.color} />
            ))}
          </Pie>
        </PieChart>
      </div>
      <ul style={{ display: "flex", flexDirection: "column", gap: 8, flex: 1, minWidth: 0, margin: 0, padding: 0, listStyle: "none" }}>
        {segments.map((s, i) => (
          <li key={i} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13 }}>
            <span style={{ width: 9, height: 9, borderRadius: 2, flexShrink: 0, background: s.color }} />
            <span style={{ color: "var(--text-secondary)", flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>{s.label}</span>
            <span className="mono tnum" style={{ color: "var(--text-primary)", fontWeight: 600 }}>
              {s.valueLabel}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
