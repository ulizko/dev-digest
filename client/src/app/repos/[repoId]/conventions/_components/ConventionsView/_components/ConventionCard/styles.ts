import type { CSSProperties } from "react";

export const s = {
  card: (accepted: boolean): CSSProperties => ({
    display: "flex",
    flexDirection: "column",
    gap: 12,
    padding: 16,
    borderRadius: 10,
    border: `1px solid ${accepted ? "var(--ok)" : "var(--border)"}`,
    background: "var(--bg-surface)",
  }),
  rule: { fontSize: 14, fontWeight: 600, lineHeight: 1.5 } satisfies CSSProperties,
  evidence: { display: "flex", flexDirection: "column", gap: 6 } satisfies CSSProperties,
  evidenceLabel: { fontSize: 11, textTransform: "uppercase", letterSpacing: "0.06em", color: "var(--text-muted)" } satisfies CSSProperties,
  path: {
    fontFamily: "var(--font-mono)",
    fontSize: 12,
    color: "var(--accent-text)",
    textDecoration: "none",
    alignSelf: "flex-start",
  } satisfies CSSProperties,
  snippet: {
    margin: 0,
    padding: "8px 10px",
    borderRadius: 6,
    background: "var(--code-bg)",
    fontFamily: "var(--font-mono)",
    fontSize: 12,
    overflowX: "auto",
    whiteSpace: "pre",
  } satisfies CSSProperties,
  confidence: { display: "flex", alignItems: "center", gap: 10, fontSize: 12, color: "var(--text-secondary)" } satisfies CSSProperties,
  bar: { flex: 1 } satisfies CSSProperties,
  actions: { display: "flex", alignItems: "center", gap: 8 } satisfies CSSProperties,
} as const;
