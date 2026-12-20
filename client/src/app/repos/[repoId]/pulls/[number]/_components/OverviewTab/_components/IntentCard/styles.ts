import type { CSSProperties } from "react";

export const s = {
  card: {
    border: "1px solid var(--border)",
    borderRadius: 8,
    background: "var(--bg-elevated)",
    padding: "14px 16px",
    display: "flex",
    flexDirection: "column",
    gap: 12,
    fontSize: 13,
  } satisfies CSSProperties,
  head: { display: "flex", alignItems: "center", flexWrap: "wrap", gap: 10 } satisfies CSSProperties,
  summary: { color: "var(--text-primary)", lineHeight: 1.5 } satisfies CSSProperties,
  label: { fontSize: 12, fontWeight: 600, color: "var(--text-muted)", marginBottom: 4 } satisfies CSSProperties,
  list: { margin: 0, paddingLeft: 18, listStyle: "disc", color: "var(--text-secondary)" } satisfies CSSProperties,
  source: { display: "flex", gap: 8, color: "var(--text-secondary)" } satisfies CSSProperties,
  sourceDim: { display: "flex", gap: 8, color: "var(--text-muted)" } satisfies CSSProperties,
  ref: { overflowWrap: "anywhere" } satisfies CSSProperties,
  warning: { color: "var(--warn)" } satisfies CSSProperties,
  footer: {
    display: "flex",
    alignItems: "center",
    flexWrap: "wrap",
    gap: 10,
    color: "var(--text-muted)",
    fontSize: 12,
  } satisfies CSSProperties,
  spacer: { marginLeft: "auto" } satisfies CSSProperties,
  empty: { display: "flex", alignItems: "center", gap: 12, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
