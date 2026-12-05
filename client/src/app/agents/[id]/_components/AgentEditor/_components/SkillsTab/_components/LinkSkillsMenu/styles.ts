import type { CSSProperties } from "react";

export const s = {
  wrap: { position: "relative" } satisfies CSSProperties,
  panel: {
    position: "absolute",
    right: 0,
    top: "calc(100% + 6px)",
    zIndex: 20,
    width: 260,
    padding: 10,
    borderRadius: 8,
    border: "1px solid var(--border-strong)",
    background: "var(--bg-elevated)",
    boxShadow: "var(--shadow-drawer)",
  } satisfies CSSProperties,
  list: { display: "flex", flexDirection: "column", gap: 8, maxHeight: 260, overflowY: "auto" } satisfies CSSProperties,
  footer: { display: "flex", justifyContent: "flex-end", marginTop: 10 } satisfies CSSProperties,
  none: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
