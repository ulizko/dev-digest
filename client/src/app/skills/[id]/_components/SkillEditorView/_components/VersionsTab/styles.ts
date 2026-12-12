import type { CSSProperties } from "react";
import type { DiffLine } from "./helpers";

const LINE_COLORS: Record<DiffLine["kind"], CSSProperties> = {
  same: { color: "var(--text-secondary)" },
  add: { color: "var(--ok)", background: "var(--ok-bg)" },
  del: { color: "var(--crit)", background: "var(--crit-bg)" },
};

export const s = {
  wrap: { display: "flex", gap: 24, alignItems: "flex-start" } satisfies CSSProperties,
  list: { listStyle: "none", margin: 0, padding: 0, width: 240, flexShrink: 0, display: "flex", flexDirection: "column", gap: 6 } satisfies CSSProperties,
  item: (active: boolean): CSSProperties => ({
    width: "100%",
    display: "flex",
    alignItems: "baseline",
    gap: 8,
    padding: "8px 12px",
    borderRadius: 8,
    border: "1px solid " + (active ? "var(--accent)" : "var(--border)"),
    background: "var(--bg-surface)",
    color: "var(--text-primary)",
    cursor: "pointer",
    textAlign: "left",
  }),
  current: { fontSize: 11, color: "var(--accent)" } satisfies CSSProperties,
  date: { marginLeft: "auto", fontSize: 11, color: "var(--text-muted)" } satisfies CSSProperties,
  pane: { flex: 1, minWidth: 0 } satisfies CSSProperties,
  paneHead: { display: "flex", alignItems: "center", gap: 12, marginBottom: 12 } satisfies CSSProperties,
  title: { fontSize: 13, fontWeight: 600, flex: 1 } satisfies CSSProperties,
  muted: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  diff: {
    margin: 0,
    padding: "10px 0",
    fontSize: 12.5,
    lineHeight: 1.55,
    whiteSpace: "pre-wrap",
    background: "var(--bg-elevated)",
    border: "1px solid var(--border)",
    borderRadius: 8,
  } satisfies CSSProperties,
  line: (kind: DiffLine["kind"]): CSSProperties => ({ padding: "0 14px", ...LINE_COLORS[kind] }),
} as const;
