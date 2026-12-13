import type { CSSProperties } from "react";

export const s = {
  body: { padding: "20px 24px" } satisfies CSSProperties,
  list: { display: "flex", flexDirection: "column", gap: 8, maxHeight: 200, overflowY: "auto" } satisfies CSSProperties,
  footer: { display: "flex", justifyContent: "flex-end", gap: 8 } satisfies CSSProperties,
} as const;
