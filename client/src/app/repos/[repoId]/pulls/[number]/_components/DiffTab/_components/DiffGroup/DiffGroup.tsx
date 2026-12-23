"use client";

import React from "react";
import { Icon } from "@devdigest/ui";
import { chevronFor } from "@/components/diff-viewer";

interface DiffGroupProps {
  color: string;
  label: string;
  description: string;
  filesCountLabel: string;
  filesWithFindings: number | null;
  findingsLabel?: string;
  defaultOpen: boolean;
  children: React.ReactNode;
}

const styles = {
  header: {
    position: "sticky",
    top: "var(--pr-header-h, 0px)",
    zIndex: 2,
    display: "flex",
    alignItems: "center",
    gap: 10,
    width: "100%",
    padding: "10px 4px",
    background: "var(--bg-primary)",
    border: "none",
    borderBottom: "1px solid var(--border)",
    color: "var(--text-primary)",
    cursor: "pointer",
    textAlign: "left",
  },
  label: { fontSize: 14, fontWeight: 700 },
  description: { fontSize: 13, color: "var(--text-muted)", flex: 1, minWidth: 0 },
  meta: { fontSize: 12, color: "var(--text-muted)", display: "inline-flex", alignItems: "center", gap: 10 },
  body: { padding: "10px 0 18px" },
} satisfies Record<string, React.CSSProperties>;

export function DiffGroup({
  color,
  label,
  description,
  filesCountLabel,
  filesWithFindings,
  findingsLabel,
  defaultOpen,
  children,
}: DiffGroupProps) {
  // Only the user's choice is state: the default can change under a mounted group.
  const [choice, setChoice] = React.useState<boolean | null>(null);
  const open = choice ?? defaultOpen;
  return (
    <div>
      <button type="button" aria-expanded={open} style={styles.header} onClick={() => setChoice(!open)}>
        <Icon.ChevronRight size={13} style={chevronFor(open)} />
        <span aria-hidden style={{ width: 10, height: 10, borderRadius: 2, background: color }} />
        <span style={styles.label}>{label}</span>
        <span style={styles.description}>{description}</span>
        <span style={styles.meta}>
          {filesWithFindings !== null && (
            <span aria-label={findingsLabel} style={{ color: "var(--crit)" }}>
              ● {filesWithFindings}
            </span>
          )}
          <span>{filesCountLabel}</span>
        </span>
      </button>
      {open && <div style={styles.body}>{children}</div>}
    </div>
  );
}
