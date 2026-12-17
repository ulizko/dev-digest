"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { Badge, Icon, Skeleton } from "@devdigest/ui";
import { usePrHistory } from "@/lib/hooks/blast";
import { ApiError } from "@/lib/api";
import { githubPrUrl } from "@/lib/github-urls";
import { s } from "./styles";

interface PriorPrsProps {
  prId: string | null;
  headSha: string;
  repoFullName: string | null;
}

export function PriorPrs({ prId, headSha, repoFullName }: PriorPrsProps) {
  const t = useTranslations("blast.history");
  const [opened, setOpened] = useState(false);
  const { data, error } = usePrHistory(prId, headSha, opened);

  return (
    <details style={s.box} onToggle={(e) => e.currentTarget.open && setOpened(true)}>
      <summary style={s.summary}>
        <Icon.History size={15} style={{ color: "var(--text-muted)" }} />
        <span style={s.title}>{t("title")}</span>
        {data && <Badge>{data.history.length}</Badge>}
        <Icon.ChevronDown size={15} style={s.chevron} />
      </summary>
      <div style={s.body}>
        {error ? (
          <p style={s.muted}>
            {error instanceof ApiError ? error.message : t("error")}{" "}
            <Link href="/settings/api-keys" style={s.link}>
              {t("settings")}
            </Link>
          </p>
        ) : !data ? (
          <Skeleton height={44} />
        ) : data.history.length === 0 ? (
          <p style={s.muted}>{t("empty")}</p>
        ) : (
          <ul style={s.list}>
            {data.history.map((h) => (
              <li key={`${h.repo}#${h.pr_number}`} style={s.item}>
                <a href={githubPrUrl(h.repo, h.pr_number)} target="_blank" rel="noreferrer" style={s.prLink}>
                  #{h.pr_number} {h.title}
                </a>
                <span style={s.meta}>
                  {t("meta", { author: h.author, date: new Date(h.merged_at) })}
                  {h.repo !== repoFullName && <span className="mono"> · {h.repo}</span>}
                </span>
                <span className="mono" style={s.files}>
                  {h.files_overlap.join(", ")}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </details>
  );
}
