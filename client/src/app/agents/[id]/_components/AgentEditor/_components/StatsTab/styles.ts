import type { CSSProperties } from "react";

export const s = {
  wrap: { display: "flex", flexDirection: "column", gap: 18 },
  picker: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 14 },
  options: { display: "flex", gap: 2, padding: 2, border: "1px solid var(--border)", borderRadius: 8 },
  range: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 },
  day: { display: "flex", alignItems: "center", gap: 6, fontSize: 12.5, color: "var(--text-secondary)" },
  dayInput: {
    padding: "4px 8px",
    fontSize: 13,
    color: "var(--text-primary)",
    background: "var(--bg-elevated)",
    border: "1px solid var(--border-strong)",
    borderRadius: 6,
  },
  rangeError: { fontSize: 12.5, color: "var(--crit)" },
  notice: { fontSize: 13, color: "var(--text-secondary)" },
  meta: { display: "flex", flexWrap: "wrap", gap: "4px 18px", fontSize: 12.5, color: "var(--text-muted)" },
  grid: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14 },
  smallValue: { fontSize: 18 },
  note: { display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 6 },
} satisfies Record<string, CSSProperties>;
