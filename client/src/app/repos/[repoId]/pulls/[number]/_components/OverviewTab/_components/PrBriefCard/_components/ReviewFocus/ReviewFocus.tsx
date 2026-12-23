"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Badge, SectionLabel } from "@devdigest/ui";
import type { BriefFocusItem } from "@devdigest/shared";
import type { DiffTarget } from "@/components/diff-viewer";
import { s } from "../../styles";

interface ReviewFocusProps {
  items: BriefFocusItem[];
  onOpenFile: (target: DiffTarget) => void;
}

export function ReviewFocus({ items, onOpenFile }: ReviewFocusProps) {
  const t = useTranslations("brief");
  return (
    <div style={s.box}>
      <SectionLabel icon="ListChecks" right={items.length > 0 ? <Badge>{items.length}</Badge> : undefined}>
        {t("block.focus")}
      </SectionLabel>
      {items.length === 0 ? (
        <div style={s.muted}>{t("noFocus")}</div>
      ) : (
        <ol style={s.list}>
          {items.map((item) => (
            <li key={`${item.file}:${item.line}`} style={s.focusItem}>
              <button
                type="button"
                className="mono"
                style={s.link}
                onClick={() => onOpenFile({ path: item.file, line: item.line })}
              >
                {item.file}:{item.line}
              </button>{" "}
              — {item.reason}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
