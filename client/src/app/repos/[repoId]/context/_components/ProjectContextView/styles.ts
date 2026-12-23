import type { CSSProperties } from "react";

export const s = {
  page: { display: "flex", flexDirection: "column", gap: 16, height: "100%", padding: "24px 32px" } satisfies CSSProperties,
  header: { display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16 } satisfies CSSProperties,
  h1: { fontSize: 24, fontWeight: 700, letterSpacing: "-0.02em" } satisfies CSSProperties,
  skeletons: { display: "flex", flexDirection: "column", gap: 12 } satisfies CSSProperties,
  panes: {
    display: "grid",
    gridTemplateColumns: "minmax(240px, 340px) minmax(0, 1fr)",
    gridTemplateRows: "minmax(0, 1fr)",
    gap: 16,
    flex: 1,
    minHeight: 360,
  } satisfies CSSProperties,
  detail: { display: "flex", flexDirection: "column", gap: 8, minHeight: 0 } satisfies CSSProperties,
  preview: {
    flex: 1,
    overflow: "auto",
    border: "1px solid var(--border)",
    borderRadius: 8,
    padding: "16px 20px",
    overflowWrap: "anywhere",
  } satisfies CSSProperties,
  muted: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  footer: { display: "flex", flexWrap: "wrap", gap: 16, fontSize: 12, color: "var(--text-muted)" } satisfies CSSProperties,
} as const;
