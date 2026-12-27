import type { CSSProperties } from "react";

export const s = {
  breakdown: { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(320px, 100%), 1fr))", gap: 14 },
  card: {
    display: "flex",
    flexDirection: "column",
    gap: 16,
    padding: 18,
    background: "var(--bg-elevated)",
    border: "1px solid var(--border)",
    borderRadius: 9,
  },
  h2: { fontSize: 14, fontWeight: 600 },
  estimate: { fontSize: 12.5, color: "var(--text-muted)" },
  agentName: { fontSize: 18, overflowWrap: "anywhere" },
} satisfies Record<string, CSSProperties>;
