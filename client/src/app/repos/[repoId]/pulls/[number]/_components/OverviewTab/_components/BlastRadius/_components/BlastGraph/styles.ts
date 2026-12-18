import type { CSSProperties } from "react";
import type { GraphNodeKind } from "../../helpers";

export const s = {
  svg: { display: "block", width: "100%", height: "auto", overflow: "visible" } satisfies CSSProperties,
  wrap: { padding: "14px 16px", borderTop: "1px solid var(--border)" } satisfies CSSProperties,
  wrapFirst: { padding: "14px 16px" } satisfies CSSProperties,
  edge: { fill: "none", stroke: "var(--border-strong)", strokeWidth: 1.25 } satisfies CSSProperties,
  label: { fontSize: 12, fill: "var(--text-primary)" } satisfies CSSProperties,
  labelMuted: { fontSize: 12, fill: "var(--text-muted)" } satisfies CSSProperties,
  legend: {
    display: "flex",
    flexWrap: "wrap",
    gap: 18,
    marginTop: 12,
    fontSize: 12,
    color: "var(--text-muted)",
  } satisfies CSSProperties,
  legendItem: { display: "inline-flex", alignItems: "center", gap: 6 } satisfies CSSProperties,
  dot: (color: string): CSSProperties => ({
    width: 8,
    height: 8,
    borderRadius: "50%",
    border: `1.5px solid ${color}`,
    background: "var(--bg-elevated)",
  }),
} as const;

export const nodeStroke: Record<GraphNodeKind, string> = {
  symbol: "var(--accent)",
  endpoint: "var(--accent)",
  caller: "var(--border-strong)",
  cron: "var(--warn)",
  more: "var(--border-strong)",
};

export const nodeFill: Record<GraphNodeKind, string> = {
  symbol: "var(--accent-bg)",
  endpoint: "var(--accent-bg)",
  caller: "var(--bg-surface)",
  cron: "var(--warn-bg)",
  more: "transparent",
};
