/* CodeLine — one rendered diff line: gutter number, +/- sign, text, plus the
   hover "+" affordance, any anchored comment threads, and an inline composer. */
"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Icon, SEV } from "@devdigest/ui";
import type { FindingRecord } from "@devdigest/shared";
import { commentTargetFor, type CommentThread, type DiffCommentApi, cs } from "../comments";
import { type Line } from "../helpers";
import { topSeverity, type DiffFindingApi } from "../findings";
import { s, lineRowFor, lineSignFor, targetScrollMargin } from "../styles";
import { CommentThreadView } from "../CommentThreadView";
import { InlineComposer } from "../InlineComposer";

const SEV_LABEL_KEY = {
  CRITICAL: "sevBlocker",
  WARNING: "sevWarning",
  SUGGESTION: "sevSuggestion",
} as const;

const sevPill: React.CSSProperties = {
  marginLeft: "auto",
  alignSelf: "center",
  flexShrink: 0,
  display: "inline-flex",
  alignItems: "center",
  gap: 4,
  padding: "0 6px",
  marginRight: 8,
  borderRadius: 4,
  fontSize: 11,
  fontWeight: 600,
  lineHeight: "16px",
};

export function CodeLine({
  ln,
  path,
  threads,
  commenting,
  findings,
  lineFindings = [],
  rowRef,
}: {
  ln: Line;
  path: string;
  threads: CommentThread[];
  commenting?: DiffCommentApi;
  findings?: DiffFindingApi;
  lineFindings?: FindingRecord[];
  rowRef?: React.Ref<HTMLDivElement>;
}) {
  const t = useTranslations("shell.diffViewer");
  const [hover, setHover] = React.useState(false);
  const [composing, setComposing] = React.useState(false);

  if (ln.kind === "hunk") {
    return (
      <div className="mono" style={s.hunk}>
        {ln.text}
      </div>
    );
  }

  const sign = ln.kind === "add" ? "+" : ln.kind === "del" ? "−" : "";
  const target = commenting?.canComment ? commentTargetFor(ln) : null;
  const top = topSeverity(lineFindings);
  const SevIcon = top ? Icon[SEV[top].icon] : null;
  const showAdd = hover && !!target && !composing;

  return (
    <div
      ref={rowRef}
      style={rowRef ? { ...cs.rowWrap, scrollMarginTop: targetScrollMargin } : cs.rowWrap}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      <div
        data-finding-severity={top ?? undefined}
        style={{ ...lineRowFor(ln.kind), ...(top ? { boxShadow: `inset 3px 0 0 ${SEV[top].c}` } : null) }}
      >
        <span className="mono tnum" style={{ ...s.lineNo, position: "relative" }}>
          {showAdd && target && (
            <button
              type="button"
              title="Add a comment on this line"
              aria-label="Add a comment on this line"
              onClick={() => setComposing(true)}
              style={cs.addBtn}
            >
              +
            </button>
          )}
          {ln.newNo ?? ln.oldNo ?? ""}
        </span>
        <span className="mono" style={lineSignFor(ln.kind)}>
          {sign}
        </span>
        <span className="mono" style={s.lineText}>
          {ln.text || " "}
        </span>
        {top && SevIcon && (
          <span style={{ ...sevPill, color: SEV[top].c, background: SEV[top].bg }}>
            <SevIcon size={11} />
            {t(SEV_LABEL_KEY[top])}
          </span>
        )}
      </div>

      {commenting &&
        commenting.showComments &&
        threads.map((th) => (
          <CommentThreadView key={th.rootId} thread={th} commenting={commenting} path={path} />
        ))}

      {findings?.show && lineFindings.length > 0 && (
        <div style={cs.thread}>
          {lineFindings.map((f) => (
            <React.Fragment key={f.id}>{findings.renderFinding(f)}</React.Fragment>
          ))}
        </div>
      )}

      {commenting && composing && target && (
        <InlineComposer
          commenting={commenting}
          path={path}
          line={target.line}
          side={target.side}
          onClose={() => setComposing(false)}
        />
      )}
    </div>
  );
}
