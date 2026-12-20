"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SectionLabel, Button, Skeleton, ErrorState } from "@devdigest/ui";
import { DiffViewer, diffStyles, type DiffCommentApi } from "@/components/diff-viewer";
import { usePrComments, useCreatePrComment, useSmartDiff } from "@/lib/hooks/reviews";
import { notify } from "@/lib/toast";
import type { PrFile } from "@devdigest/shared";
import { ROLE_META } from "./constants";
import { orderedGroups } from "./helpers";
import { DiffGroup } from "./_components/DiffGroup";

interface DiffTabProps {
  prId: string | null;
  filesCount: number;
  files: PrFile[];
  /** Inline commenting is offered only on open PRs (GitHub rejects otherwise). */
  canComment?: boolean;
}

export function DiffTab({ prId, filesCount, files, canComment }: DiffTabProps) {
  const t = useTranslations("prReview.smartDiff");
  const { data: comments } = usePrComments(prId);
  const smartDiff = useSmartDiff(prId);
  const [smartOrder, setSmartOrder] = React.useState(true);
  const create = useCreatePrComment(prId);
  // Comments start hidden so the diff is clean by default — toggle to reveal.
  const [showComments, setShowComments] = React.useState(false);

  const commentCount = comments?.length ?? 0;

  const commenting: DiffCommentApi = {
    comments: comments ?? [],
    canComment: !!canComment && !!prId,
    showComments,
    posting: create.isPending,
    onSubmit: async (input) => {
      try {
        const res = await create.mutateAsync(input);
        setShowComments(true); // a just-posted comment shouldn't stay hidden
        return res;
      } catch (err) {
        notify.error(err instanceof Error ? err.message : "Couldn't post the comment to GitHub.");
        throw err;
      }
    },
  };

  const additions = files.reduce((sum, f) => sum + f.additions, 0);
  const deletions = files.reduce((sum, f) => sum + f.deletions, 0);

  const renderSmartOrder = () => {
    if (smartDiff.isError) return <ErrorState title={t("loadError")} onRetry={() => smartDiff.refetch()} />;
    if (!smartDiff.data) return <Skeleton height={120} />;
    return (
      <div>
        {orderedGroups(smartDiff.data, files).map((g) => {
          const meta = ROLE_META[g.role];
          return (
            <DiffGroup
              key={g.role}
              color={meta.color}
              label={t(meta.labelKey)}
              description={t(meta.descKey)}
              filesCountLabel={t("filesCount", { count: g.files.length })}
              filesWithFindings={null}
              defaultOpen={meta.defaultOpen}
            >
              <DiffViewer files={g.files} commenting={commenting} />
            </DiffGroup>
          );
        })}
      </div>
    );
  };

  return (
    <section>
      <SectionLabel
        icon="Code"
        right={
          commentCount > 0 ? (
            <Button
              kind="ghost"
              size="sm"
              icon={showComments ? "EyeOff" : "Eye"}
              onClick={() => setShowComments((v) => !v)}
            >
              {showComments ? t("hideComments") : t("showComments")} ({commentCount})
            </Button>
          ) : undefined
        }
      >
        {smartOrder ? t("header") : t("filesChanged")}
      </SectionLabel>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
        <span className="mono tnum" style={{ fontSize: 13, color: "var(--text-secondary)" }}>
          {t("filesCount", { count: filesCount })} ·{" "}
          <span style={diffStyles.addText}>+{additions}</span> <span style={diffStyles.delText}>−{deletions}</span>
        </span>
        <div style={{ display: "inline-flex", gap: 2, padding: 2, border: "1px solid var(--border)", borderRadius: 8 }}>
          <Button size="sm" kind="tertiary" active={smartOrder} aria-pressed={smartOrder} onClick={() => setSmartOrder(true)}>
            {t("smartOrder")}
          </Button>
          <Button size="sm" kind="tertiary" active={!smartOrder} aria-pressed={!smartOrder} onClick={() => setSmartOrder(false)}>
            {t("originalOrder")}
          </Button>
        </div>
      </div>
      {smartOrder ? renderSmartOrder() : <DiffViewer files={files} commenting={commenting} />}
    </section>
  );
}
