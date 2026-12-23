"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { SectionLabel, Button, Skeleton, ErrorState } from "@devdigest/ui";
import { DiffViewer, diffStyles, type DiffCommentApi, type DiffFindingApi, type DiffTarget } from "@/components/diff-viewer";
import { usePrComments, useCreatePrComment, useSmartDiff, usePrReviews, useFindingAction } from "@/lib/hooks/reviews";
import { notify } from "@/lib/toast";
import type { FindingRecord, PrFile } from "@devdigest/shared";
import { ROLE_META } from "./constants";
import { orderedGroups, latestReviewFindings, findingsByFile, filesWithFindings, hasReview } from "./helpers";
import { FindingCard } from "../FindingCard";
import { DiffGroup } from "./_components/DiffGroup";

interface DiffTabProps {
  prId: string | null;
  filesCount: number;
  files: PrFile[];
  /** Inline commenting is offered only on open PRs (GitHub rejects otherwise). */
  canComment?: boolean;
  repoFullName?: string | null;
  headSha?: string | null;
  /** File (and line) to jump to, set by the PR Brief on Overview. */
  target?: DiffTarget | null;
}

export function DiffTab({ prId, filesCount, files, canComment, repoFullName, headSha, target }: DiffTabProps) {
  const t = useTranslations("prReview.smartDiff");
  const { data: comments } = usePrComments(prId);
  const smartDiff = useSmartDiff(prId);
  const [smartOrder, setSmartOrder] = React.useState(true);
  const create = useCreatePrComment(prId);
  const { data: reviews } = usePrReviews(prId);
  const findingAction = useFindingAction();
  const [commentsChoice, setShowComments] = React.useState<boolean | null>(null);

  const [jumped, setJumped] = React.useState(false);
  const targetInDiff = !!target && files.some((f) => f.path === target.path);
  const jump = (scrollTo: HTMLElement, file: HTMLElement) => {
    if (jumped) return;
    setJumped(true);
    scrollTo.scrollIntoView({ block: "start" });
    file.focus({ preventScroll: true });
  };

  const commentCount = comments?.length ?? 0;
  const reviewed = hasReview(reviews ?? []);
  const byFile = React.useMemo(() => findingsByFile(latestReviewFindings(reviews ?? [])), [reviews]);
  const findingsCount = React.useMemo(() => [...byFile.values()].reduce((n, list) => n + list.length, 0), [byFile]);
  const showComments = commentsChoice ?? findingsCount > 0;

  const findingApi: DiffFindingApi = {
    byFile,
    show: showComments,
    renderFinding: (f: FindingRecord) => (
      <FindingCard
        f={f}
        defaultExpanded
        onAction={(action) => findingAction.mutate({ findingId: f.id, action, prId: prId ?? undefined })}
        pending={findingAction.isPending}
        repoFullName={repoFullName}
        headSha={headSha}
      />
    ),
  };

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
    // Wait for fresh groups before jumping, so files don't regroup under the reader.
    if (!smartDiff.data || (targetInDiff && !jumped && smartDiff.isFetching)) return <Skeleton height={120} />;
    return (
      <div>
        {orderedGroups(smartDiff.data, files).map((g) => {
          const meta = ROLE_META[g.role];
          const withFindings = (reviewed && filesWithFindings(g.files, byFile)) || null;
          return (
            <DiffGroup
              key={g.role}
              color={meta.color}
              label={t(meta.labelKey)}
              description={t(meta.descKey)}
              filesCountLabel={t("filesCount", { count: g.files.length })}
              filesWithFindings={withFindings}
              findingsLabel={t("filesWithFindings", { count: withFindings ?? 0 })}
              defaultOpen={meta.defaultOpen || g.files.some((f) => f.path === target?.path)}
            >
              <DiffViewer files={g.files} commenting={commenting} findings={findingApi} target={target} onTargetMount={jump} />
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
          commentCount + findingsCount > 0 ? (
            <Button
              kind="ghost"
              size="sm"
              icon={showComments ? "EyeOff" : "Eye"}
              onClick={() => setShowComments(!showComments)}
            >
              {showComments ? t("hideComments") : t("showComments")} ({commentCount + findingsCount})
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
      {reviews && !reviewed && (
        <div style={{ fontSize: 12.5, color: "var(--text-muted)", marginBottom: 12 }}>{t("notReviewed")}</div>
      )}
      {target && !targetInDiff && (
        <div role="status" style={{ fontSize: 13, color: "var(--warn)", marginBottom: 12 }}>
          {t("notInDiff")}
        </div>
      )}
      {smartOrder ? (
        renderSmartOrder()
      ) : (
        <DiffViewer files={files} commenting={commenting} findings={findingApi} target={target} onTargetMount={jump} />
      )}
    </section>
  );
}
