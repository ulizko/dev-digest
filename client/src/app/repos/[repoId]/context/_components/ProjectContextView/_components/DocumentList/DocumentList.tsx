"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { ProjectDocument } from "@devdigest/shared";
import { MAX_DOCUMENT_CHARS } from "@/lib/project-context";
import { s } from "./styles";

export function DocumentList({
  documents,
  selected,
  onSelect,
}: {
  documents: ProjectDocument[];
  selected: string | null;
  onSelect: (path: string) => void;
}) {
  const t = useTranslations("context");
  const [filter, setFilter] = React.useState("");
  const needle = filter.toLowerCase();
  const matches = documents.filter((d) => d.path.toLowerCase().includes(needle));

  return (
    <div style={s.pane}>
      <input
        type="search"
        aria-label={t("filterLabel")}
        placeholder={t("filterPlaceholder")}
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        style={s.filter}
      />
      {matches.length === 0 ? (
        <p style={s.noMatch}>{t("noMatch")}</p>
      ) : (
        <ul aria-label={t("listLabel")} style={s.list}>
          {matches.map((d) => {
            const slash = d.path.lastIndexOf("/");
            return (
              <li key={d.path}>
                <button
                  type="button"
                  aria-current={d.path === selected ? "true" : undefined}
                  onClick={() => onSelect(d.path)}
                  style={s.row(d.path === selected)}
                >
                  <span style={s.name}>{d.path.slice(slash + 1)}</span>
                  <span style={s.meta}>
                    <span>{d.path.slice(0, slash)}</span>
                    <span>{d.type}</span>
                    <span>
                      {d.state === "too_large"
                        ? t("tooLarge", { limit: MAX_DOCUMENT_CHARS })
                        : t("tokens", { count: d.tokens ?? 0 })}
                    </span>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
