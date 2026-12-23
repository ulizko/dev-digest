/* FileCard — one collapsible file in the diff: header (path, +/- stat, comment
   count) and, when open, its parsed lines plus any outdated comments. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, SEV } from "@devdigest/ui";
import type { FindingRecord } from "@devdigest/shared";
import type { PrFile } from "@/lib/types";
import { AUTO_EXPAND_MAX_LINES } from "../constants";
import { parsePatch, targetRowIndex, type DiffTarget, type Line } from "../helpers";
import {
  buildThreads,
  keysForLine,
  partitionThreads,
  type CommentThread,
  type DiffCommentApi,
} from "../comments";
import { partitionFindings, topSeverity, type DiffFindingApi } from "../findings";
import { s, chevronFor, targetCard } from "../styles";
import { CodeLine } from "../CodeLine";
import { OutdatedComments } from "../OutdatedComments";
import { FindingsOutsidePatch } from "../FindingsOutsidePatch";

/** Threads anchored to a given parsed line (RIGHT=new, LEFT=old). */
function threadsForLine(ln: Line, matched: Map<string, CommentThread[]>): CommentThread[] {
  if (matched.size === 0) return [];
  const out: CommentThread[] = [];
  for (const key of keysForLine(ln)) {
    const list = matched.get(key);
    if (list) out.push(...list);
  }
  return out;
}

function findingsForLine(ln: Line, matched: Map<string, FindingRecord[]>): FindingRecord[] {
  return keysForLine(ln).flatMap((key) => matched.get(key) ?? []);
}

export function FileCard({
  file,
  commenting,
  findings,
  target,
  onTargetMount,
}: {
  file: PrFile;
  commenting?: DiffCommentApi;
  findings?: DiffFindingApi;
  /** Set only on the file a jump points at. */
  target?: DiffTarget | null;
  onTargetMount?: (scrollTo: HTMLElement, file: HTMLElement) => void;
}) {
  const t = useTranslations("shell");
  const [open, setOpen] = React.useState(
    !!target || (file.additions ?? 0) + (file.deletions ?? 0) <= AUTO_EXPAND_MAX_LINES
  );
  const lines = React.useMemo(() => parsePatch(file.patch), [file.patch]);
  const targetRow = target ? targetRowIndex(lines, target.line) : -1;
  const cardRef = React.useRef<HTMLDivElement>(null);
  const rowRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const card = cardRef.current;
    if (target && card) onTargetMount?.(rowRef.current ?? card, card);
    // Reported on mount only: the jump happens once.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const renderedKeys = React.useMemo(() => new Set(lines.flatMap(keysForLine)), [lines]);

  // Group this file's comments into threads, then split into ones we can anchor
  // to a rendered line vs. "outdated" (GitHub dropped the line / it's not here).
  const comments = commenting?.comments;
  const { matched, outdated } = React.useMemo(() => {
    if (!comments) return { matched: new Map<string, CommentThread[]>(), outdated: [] };
    const fileThreads = buildThreads(comments.filter((c) => c.path === file.path));
    return partitionThreads(fileThreads, renderedKeys);
  }, [comments, file.path, renderedKeys]);

  const fileFindings = findings?.byFile.get(file.path);
  const { matched: matchedFindings, outside: outsideFindings } = React.useMemo(
    () => partitionFindings(fileFindings ?? [], renderedKeys),
    [fileFindings, renderedKeys],
  );
  const fileTop = topSeverity(fileFindings ?? []);

  const commentCount = commenting
    ? commenting.comments.filter((c) => c.path === file.path).length
    : 0;

  return (
    <div
      ref={cardRef}
      style={target ? { ...s.fileCard, ...targetCard } : s.fileCard}
      {...(target ? { role: "group", "aria-label": file.path, "aria-current": "true", tabIndex: -1 } : null)}
    >
      <div onClick={() => setOpen((o) => !o)} style={s.fileHeader}>
        <Icon.ChevronRight size={13} style={chevronFor(open)} />
        <Icon.FileText size={14} style={s.fileIcon} />
        <span className="mono" style={s.filePath}>
          {file.path}
        </span>
        {fileTop && (
          <span aria-label={t("diffViewer.fileHasFindings")} role="img" style={{ color: SEV[fileTop].c, fontSize: 12 }}>
            ●
          </span>
        )}
        <span className="mono tnum" style={s.fileStat}>
          <span style={s.addText}>+{file.additions}</span>{" "}
          <span style={s.delText}>−{file.deletions}</span>
        </span>
        {commentCount > 0 && (
          <span
            style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12, color: "var(--text-muted)" }}
          >
            <Icon.MessageSquare size={12} />
            {commentCount}
          </span>
        )}
      </div>
      {open && (
        <div style={s.fileBody}>
          {lines.length === 0 ? (
            <div style={s.noDiff}>{t("diffViewer.noDiffText")}</div>
          ) : (
            lines.map((ln, i) => (
              <CodeLine
                key={i}
                ln={ln}
                path={file.path}
                threads={threadsForLine(ln, matched)}
                commenting={commenting}
                findings={findings}
                lineFindings={findingsForLine(ln, matchedFindings)}
                rowRef={i === targetRow ? rowRef : undefined}
              />
            ))
          )}
          {commenting && commenting.showComments && <OutdatedComments threads={outdated} />}
          {findings?.show && <FindingsOutsidePatch findings={outsideFindings} renderFinding={findings.renderFinding} />}
        </div>
      )}
    </div>
  );
}
