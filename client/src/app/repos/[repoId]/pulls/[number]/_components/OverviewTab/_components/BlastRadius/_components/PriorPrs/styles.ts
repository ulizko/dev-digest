import type { CSSProperties } from "react";

export const s = {
  box: { marginTop: 16, border: "1px solid var(--border)", borderRadius: 10 } satisfies CSSProperties,
  summary: {
    display: "flex",
    alignItems: "center",
    gap: 10,
    padding: "12px 16px",
    cursor: "pointer",
    listStyle: "none",
  } satisfies CSSProperties,
  title: { fontSize: 14, fontWeight: 600, color: "var(--text-primary)" } satisfies CSSProperties,
  chevron: { marginLeft: "auto", color: "var(--text-muted)" } satisfies CSSProperties,
  body: { padding: "0 16px 14px" } satisfies CSSProperties,
  muted: { margin: 0, fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  link: { color: "var(--accent-text)" } satisfies CSSProperties,
  list: { margin: 0, padding: 0, listStyle: "none", display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
  item: { display: "flex", flexDirection: "column", gap: 2 } satisfies CSSProperties,
  prLink: { fontSize: 13, color: "var(--text-primary)", textDecoration: "none" } satisfies CSSProperties,
  meta: { fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
  files: {
    fontSize: 12,
    color: "var(--text-secondary)",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
  } satisfies CSSProperties,
} as const;
