import type { CSSProperties } from "react";

export const s = {
  body: { padding: "20px 24px", overflowY: "auto", display: "flex", flexDirection: "column", gap: 18 } satisfies CSSProperties,
  meta: { display: "flex", alignItems: "center", gap: 10, fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  label: { fontSize: 12, fontWeight: 600, color: "var(--text-muted)", marginBottom: 6 } satisfies CSSProperties,
  description: { fontSize: 14, color: "var(--text-secondary)" } satisfies CSSProperties,
  notice: {
    fontSize: 13,
    color: "var(--warn)",
    background: "var(--warn-bg)",
    padding: "10px 12px",
    borderRadius: 7,
    marginBottom: 20,
  } satisfies CSSProperties,
  ignored: { fontSize: 12, color: "var(--text-muted)", paddingLeft: 18, display: "flex", flexDirection: "column", gap: 4 } satisfies CSSProperties,
  footer: { display: "flex", alignItems: "center", gap: 10 } satisfies CSSProperties,
  confirmText: { fontSize: 13, fontWeight: 600, color: "var(--crit)", marginRight: "auto" } satisfies CSSProperties,
} as const;
