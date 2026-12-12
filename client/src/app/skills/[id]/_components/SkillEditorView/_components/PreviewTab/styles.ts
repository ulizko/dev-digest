import type { CSSProperties } from "react";

export const s = {
  wrap: { maxWidth: 820 } satisfies CSSProperties,
  head: { display: "flex", alignItems: "baseline", gap: 12 } satisfies CSSProperties,
  label: { fontSize: 13, fontWeight: 600, color: "var(--text-secondary)" } satisfies CSSProperties,
  tokens: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  hint: { fontSize: 12, color: "var(--text-muted)", margin: "6px 0 12px" } satisfies CSSProperties,
  block: {
    margin: 0,
    padding: 16,
    fontSize: 12.5,
    lineHeight: 1.55,
    whiteSpace: "pre-wrap",
    background: "var(--bg-elevated)",
    border: "1px solid var(--border)",
    borderRadius: 8,
  } satisfies CSSProperties,
} as const;
