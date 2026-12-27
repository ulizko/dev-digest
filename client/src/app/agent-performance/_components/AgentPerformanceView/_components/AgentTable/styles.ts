import type { CSSProperties } from "react";

export const s = {
  wrap: {
    overflowX: "auto",
    background: "var(--bg-elevated)",
    border: "1px solid var(--border)",
    borderRadius: 9,
  },
  table: { width: "100%", borderCollapse: "collapse", fontSize: 13 },
  th: {
    padding: "8px 14px",
    textAlign: "left",
    fontSize: 12.5,
    fontWeight: 500,
    color: "var(--text-secondary)",
    borderBottom: "1px solid var(--border)",
  },
  sort: { marginLeft: -9 },
  td: { padding: "12px 14px", verticalAlign: "top", borderBottom: "1px solid var(--border)" },
  name: { fontWeight: 600, overflowWrap: "anywhere", minWidth: 140 },
  note: { marginTop: 4, fontSize: 12, color: "var(--text-muted)" },
  estimate: { padding: "10px 14px", fontSize: 12.5, color: "var(--text-muted)" },
  view: { color: "var(--accent-text)", fontWeight: 500 },
} satisfies Record<string, CSSProperties>;
