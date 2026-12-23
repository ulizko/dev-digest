import type { CSSProperties } from "react";

export const s = {
  pane: { display: "flex", flexDirection: "column", gap: 8, minHeight: 0 } satisfies CSSProperties,
  filter: {
    padding: "8px 12px",
    fontSize: 13,
    borderRadius: 6,
    border: "1px solid var(--border)",
    background: "var(--bg-surface)",
    color: "var(--text-primary)",
  } satisfies CSSProperties,
  list: { display: "flex", flexDirection: "column", gap: 4, overflow: "auto", listStyle: "none", padding: 0, margin: 0 } satisfies CSSProperties,
  row: (active: boolean): CSSProperties => ({
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-start",
    gap: 2,
    width: "100%",
    textAlign: "left",
    overflowWrap: "anywhere",
    padding: "8px 12px",
    borderRadius: 6,
    border: `1px solid ${active ? "var(--accent)" : "transparent"}`,
    background: active ? "var(--bg-hover)" : "transparent",
    color: "var(--text-primary)",
    cursor: "pointer",
  }),
  name: { fontSize: 13, fontWeight: 600 } satisfies CSSProperties,
  meta: { display: "flex", flexWrap: "wrap", gap: 8, fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  noMatch: { fontSize: 13, color: "var(--text-muted)", padding: "8px 12px" } satisfies CSSProperties,
} as const;
