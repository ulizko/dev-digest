"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button, ErrorState, Skeleton } from "@devdigest/ui";
import type { Skill } from "@devdigest/shared";
import { useRestoreSkillVersion, useSkillVersions } from "@/lib/hooks/skills";
import { useConfirm } from "@/lib/confirm";
import { notify } from "@/lib/toast";
import { lineDiff } from "./helpers";
import { s } from "./styles";

const MARK = { same: " ", add: "+", del: "-" } as const;

export function VersionsTab({ skill }: { skill: Skill }) {
  const t = useTranslations("skills.editor.versions");
  const { data: versions, isError, refetch } = useSkillVersions(skill.id);
  const restore = useRestoreSkillVersion();
  const confirm = useConfirm();
  const [picked, setPicked] = React.useState<number | null>(null);

  if (isError) return <ErrorState body={t("loadError")} onRetry={() => refetch()} />;
  if (!versions) return <Skeleton height={160} />;

  const selected = versions.find((v) => v.version === picked && v.version !== skill.version);

  const restoreSelected = async () => {
    if (!selected) return;
    const ok = await confirm({
      title: t("restoreTitle", { version: selected.version }),
      body: t("restoreBody"),
      confirmLabel: t("restoreConfirm"),
    });
    if (!ok) return;
    restore.mutate(
      { id: skill.id, version: selected.version },
      {
        onSuccess: (saved) => {
          notify.success(t("restored", { from: selected.version, to: saved.version }));
          setPicked(null);
        },
      },
    );
  };

  return (
    <div style={s.wrap}>
      <ol style={s.list}>
        {versions.map((v) => (
          <li key={v.version}>
            <button
              type="button"
              aria-pressed={v.version === selected?.version}
              style={s.item(v.version === selected?.version)}
              onClick={() => setPicked(v.version)}
            >
              <span className="mono">v{v.version}</span>
              {v.version === skill.version && <span style={s.current}>{t("current")}</span>}
              <span style={s.date}>{new Date(v.created_at).toLocaleString()}</span>
            </button>
          </li>
        ))}
      </ol>
      <section style={s.pane}>
        {!selected ? (
          <p style={s.muted}>{t("pick")}</p>
        ) : (
          <>
            <div style={s.paneHead}>
              <span style={s.title}>{t("diffTitle", { version: selected.version })}</span>
              {selected.body === skill.body ? (
                <span style={s.muted}>{t("same")}</span>
              ) : (
                <Button kind="primary" size="sm" icon="History" onClick={restoreSelected} disabled={restore.isPending}>
                  {t("restore", { version: selected.version })}
                </Button>
              )}
            </div>
            <pre className="mono" style={s.diff}>
              {lineDiff(skill.body, selected.body).map((line, i) => (
                <div key={i} style={s.line(line.kind)}>
                  {MARK[line.kind]} {line.text}
                </div>
              ))}
            </pre>
          </>
        )}
      </section>
    </div>
  );
}
