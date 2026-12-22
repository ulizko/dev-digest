import type { CSSProperties } from "react";

export const s = {
  row: (dropTarget: boolean): CSSProperties => ({
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "8px 12px",
    borderRadius: 8,
    border: "1px solid " + (dropTarget ? "var(--accent)" : "var(--border)"),
    background: "var(--bg-surface)",
  }),
  grip: (enabled: boolean): CSSProperties => ({
    display: "grid",
    color: "var(--text-muted)",
    cursor: enabled ? "grab" : "default",
  }),
  file: { display: "flex", flexDirection: "column", flex: 1, minWidth: 0, overflowWrap: "anywhere" } satisfies CSSProperties,
  name: { fontSize: 13, fontWeight: 600 } satisfies CSSProperties,
  meta: { display: "flex", flexWrap: "wrap", gap: 8, fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  tokens: { fontSize: 12, color: "var(--text-muted)", whiteSpace: "nowrap" } satisfies CSSProperties,
  reason: { fontSize: 12, color: "var(--warn)" } satisfies CSSProperties,
} as const;
