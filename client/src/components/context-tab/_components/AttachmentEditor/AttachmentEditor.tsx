"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Drawer, EmptyState } from "@devdigest/ui";
import type { AgentAttachments, DocumentAttachments, ProjectDocumentList } from "@devdigest/shared";
import { DocumentPreview } from "@/components/document-preview";
import type { AttachmentOwner } from "@/lib/hooks/project-context";
import { moveItem } from "@/lib/move-item";
import { DocumentRow } from "./_components/DocumentRow";
import { InheritedSection } from "./_components/InheritedSection";
import { MAX_ATTACHMENTS, WARN_TOKENS } from "./constants";
import { buildRows } from "./helpers";
import { s } from "./styles";

/** The owner loads and saves the attachments; `owner` only picks the texts. */
export function AttachmentEditor({
  owner,
  repoId,
  list,
  attachments,
  busy,
  onSave,
}: {
  owner: AttachmentOwner;
  repoId: string;
  list: ProjectDocumentList;
  attachments: DocumentAttachments & Partial<Pick<AgentAttachments, "inherited">>;
  busy: boolean;
  onSave: (paths: string[]) => void;
}) {
  const t = useTranslations("context");
  const [filter, setFilter] = React.useState("");
  const [preview, setPreview] = React.useState<string | null>(null);
  const [dragged, setDragged] = React.useState<string | null>(null);
  const [target, setTarget] = React.useState<string | null>(null);

  const paths = attachments.attachments.map((a) => a.path);
  const inherited = attachments.inherited ?? [];
  const total = [...attachments.attachments, ...inherited].reduce((sum, a) => sum + (a.state === "usable" ? (a.tokens ?? 0) : 0), 0);
  const full = paths.length >= MAX_ATTACHMENTS;
  const canReorder = !busy && filter === "";
  const needle = filter.toLowerCase();
  const rows = buildRows(list.documents, attachments.attachments);
  const matches = rows.filter((r) => r.path.toLowerCase().includes(needle));
  const inheritedMatches = inherited.filter((d) => d.path.toLowerCase().includes(needle));

  const endDrag = () => {
    setDragged(null);
    setTarget(null);
  };
  const drop = (onto: string) => {
    const from = paths.indexOf(dragged ?? "");
    const to = paths.indexOf(onto);
    endDrag();
    if (canReorder && from >= 0 && to >= 0 && from !== to) onSave(moveItem(paths, from, to));
  };

  return (
    <div style={s.wrap}>
      <div style={s.header}>
        <h2 style={s.h2}>{t(`attach.${owner}.title`)}</h2>
        <span style={s.count}>{t(`attach.${owner}.count`, { attached: paths.length, total: list.documents.length })}</span>
        <span style={s.spacer} />
        <span style={s.count}>{t("attach.total", { count: total })}</span>
      </div>
      <div role="status">
        {total > WARN_TOKENS && <p style={s.warning}>{t("attach.warning", { limit: WARN_TOKENS })}</p>}
      </div>
      <p style={s.hint}>{t(`attach.${owner}.hint`)}</p>
      {!list.cloned ? (
        <EmptyState icon="Folder" title={t("notCloned.title")} body={t("notCloned.body")} />
      ) : (
        list.documents.length === 0 && (
          <EmptyState icon="Folder" title={t("empty.title")} body={t("empty.body", { folders: list.folders.join(", ") })} />
        )
      )}
      {rows.length > 0 && (
        <>
          <input
            type="search"
            aria-label={t("filterLabel")}
            placeholder={t("filterPlaceholder")}
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            style={s.filter}
          />
          <p style={s.hint}>{filter === "" ? t("attach.orderHint") : t("attach.orderHintFiltered")}</p>
          {full && <p style={s.hint}>{t("attach.limit", { limit: MAX_ATTACHMENTS })}</p>}
          {matches.length === 0 ? (
            inheritedMatches.length === 0 && <p style={s.hint}>{t("noMatch")}</p>
          ) : (
            <ul aria-label={t("listLabel")} style={s.list}>
              {matches.map((r) => (
                <DocumentRow
                  key={r.path}
                  row={r}
                  attachedCount={paths.length}
                  full={full}
                  busy={busy}
                  canReorder={canReorder}
                  dropTarget={target === r.path}
                  onToggle={() =>
                    onSave(r.position === null ? [...paths, r.path] : paths.filter((p) => p !== r.path))
                  }
                  onMove={(delta) => onSave(moveItem(paths, r.position!, r.position! + delta))}
                  onPreview={() => setPreview(r.path)}
                  onDragStart={() => setDragged(r.path)}
                  onDragOver={dragged && canReorder ? () => setTarget(r.path) : undefined}
                  onDrop={() => drop(r.path)}
                  onDragEnd={endDrag}
                />
              ))}
            </ul>
          )}
        </>
      )}
      <InheritedSection documents={inheritedMatches} />
      {preview !== null && (
        <Drawer title={preview} onClose={() => setPreview(null)}>
          <DocumentPreview repoId={repoId} path={preview} />
        </Drawer>
      )}
    </div>
  );
}
