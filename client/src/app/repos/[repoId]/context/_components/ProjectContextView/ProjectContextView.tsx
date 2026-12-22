"use client";

import React from "react";
import { useFormatter, useNow, useTranslations } from "next-intl";
import { EmptyState, ErrorState, IconBtn, Skeleton } from "@devdigest/ui";
import type { ProjectDocumentList } from "@devdigest/shared";
import { AppShell } from "@/components/app-shell";
import { useProjectDocuments } from "@/lib/hooks/project-context";
import { DocumentList } from "./_components/DocumentList";
import { DocumentPreview } from "@/components/document-preview";
import { useRefresh } from "./hooks";
import { s } from "./styles";

export function ProjectContextView({ repoId }: { repoId: string }) {
  const t = useTranslations("context");
  const { data, isLoading, isError, refetch } = useProjectDocuments(repoId);
  const [selected, setSelected] = React.useState<string | null>(null);
  const refresh = useRefresh(repoId);

  const body = () => {
    if (isLoading) {
      return (
        <div role="progressbar" aria-label={t("loading")} style={s.skeletons}>
          <Skeleton height={44} />
          <Skeleton height={44} />
          <Skeleton height={44} />
        </div>
      );
    }
    if (isError || !data) {
      return (
        <ErrorState
          title={t("loadError.title")}
          body={t("loadError.body")}
          retryLabel={t("retry")}
          onRetry={() => refetch()}
        />
      );
    }
    if (!data.cloned) {
      return <EmptyState icon="Folder" title={t("notCloned.title")} body={t("notCloned.body")} />;
    }
    return (
      <>
        {data.documents.length === 0 ? (
          <EmptyState
            icon="Folder"
            title={t("empty.title")}
            body={t("empty.body", { folders: data.folders.join(", ") })}
          />
        ) : (
          <div style={s.panes}>
            <DocumentList documents={data.documents} selected={selected} onSelect={setSelected} />
            {selected === null ? (
              <p style={{ ...s.preview, ...s.muted }}>{t("preview.none")}</p>
            ) : (
              <div style={s.detail}>
                <UsedBy agents={data.documents.find((d) => d.path === selected)?.agent_count} />
                <section aria-label={selected} tabIndex={0} style={s.preview}>
                  <DocumentPreview repoId={repoId} path={selected} />
                </section>
              </div>
            )}
          </div>
        )}
        <Footer list={data} />
      </>
    );
  };

  return (
    <AppShell crumb={[{ label: t("crumbWorkspace") }, { label: t("title") }]}>
      <div style={s.page}>
        <div style={s.header}>
          <h1 style={s.h1}>{t("title")}</h1>
          <IconBtn
            icon="RefreshCw"
            label={t("refresh.label")}
            disabled={refresh.phase === "running"}
            onClick={refresh.start}
          />
        </div>
        <div role="status" style={s.muted}>
          {refresh.phase === "running" && t("refresh.running")}
          {refresh.phase === "updated" && t("refresh.updated")}
          {refresh.phase === "unconfirmed" && t("refresh.unconfirmed")}
          {refresh.phase === "not_updated" &&
            t("refresh.notUpdated", { reason: refresh.reason ?? t("refresh.unknownReason") })}
        </div>
        {body()}
      </div>
    </AppShell>
  );
}

function UsedBy({ agents }: { agents: number | undefined }) {
  const t = useTranslations("context");
  return agents === undefined ? null : <p style={s.muted}>{t("usedBy", { count: agents })}</p>;
}

function Footer({ list }: { list: ProjectDocumentList }) {
  const t = useTranslations("context");
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const total = list.documents.reduce((sum, d) => sum + (d.state === "usable" ? (d.tokens ?? 0) : 0), 0);
  const synced = list.last_synced_at ? Date.parse(list.last_synced_at) : null;

  return (
    <footer style={s.footer}>
      <span>{t("footer.count", { count: list.documents.length })}</span>
      <span>{t("footer.total", { count: total })}</span>
      <span>
        {synced === null
          ? t("footer.syncUnknown")
          : t("footer.synced", { when: format.relativeTime(Math.min(synced, now.getTime()), now) })}
      </span>
    </footer>
  );
}
