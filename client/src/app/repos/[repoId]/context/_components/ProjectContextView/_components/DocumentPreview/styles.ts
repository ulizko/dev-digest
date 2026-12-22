import type { CSSProperties } from "react";

export const s = {
  message: { fontSize: 13, color: "var(--text-muted)" } satisfies CSSProperties,
  skeletons: { display: "flex", flexDirection: "column", gap: 10 } satisfies CSSProperties,
} as const;
