import type { CSSProperties } from "react";

export const s = {
  body: { padding: "20px 24px", overflowY: "auto", display: "flex", flexDirection: "column", gap: 18 } satisfies CSSProperties,
  meta: { display: "flex", alignItems: "center", gap: 10, fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  label: { fontSize: 12, fontWeight: 600, color: "var(--text-muted)", marginBottom: 6 } satisfies CSSProperties,
  description: { fontSize: 14, color: "var(--text-secondary)" } satisfies CSSProperties,
} as const;
