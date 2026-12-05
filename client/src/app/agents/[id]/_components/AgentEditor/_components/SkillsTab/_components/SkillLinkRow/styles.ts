import type { CSSProperties } from "react";

export const s = {
  row: (active: boolean): CSSProperties => ({
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "8px 12px",
    borderRadius: 8,
    border: "1px solid var(--border)",
    background: "var(--bg-surface)",
    opacity: active ? 1 : 0.6,
  }),
  name: { fontSize: 13, fontWeight: 600 } satisfies CSSProperties,
  globalOff: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  spacer: { flex: 1 } satisfies CSSProperties,
} as const;
