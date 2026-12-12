import type { CSSProperties } from "react";

export const s = {
  row: (active: boolean, dropTarget: boolean): CSSProperties => ({
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "8px 12px",
    borderRadius: 8,
    border: "1px solid " + (dropTarget ? "var(--accent)" : "var(--border)"),
    background: "var(--bg-surface)",
    opacity: active ? 1 : 0.6,
  }),
  grip: (busy: boolean): CSSProperties => ({
    display: "grid",
    color: "var(--text-muted)",
    cursor: busy ? "default" : "grab",
  }),
  name: { fontSize: 13, fontWeight: 600 } satisfies CSSProperties,
  globalOff: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  spacer: { flex: 1 } satisfies CSSProperties,
} as const;
