import type { CSSProperties } from "react";

export const s = {
  badge: {
    fontSize: 11,
    fontWeight: 600,
    padding: "2px 7px",
    borderRadius: 5,
    color: "var(--warn)",
    background: "var(--warn-bg)",
  } satisfies CSSProperties,
} as const;
