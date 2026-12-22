"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { ErrorState, Markdown, Skeleton } from "@devdigest/ui";
import { ApiError } from "@/lib/api";
import { useProjectDocument } from "@/lib/hooks/project-context";
import { MAX_DOCUMENT_CHARS } from "@/lib/project-context";
import { s } from "./styles";

export function DocumentPreview({ repoId, path }: { repoId: string; path: string }) {
  const t = useTranslations("context");
  const { data, error, refetch } = useProjectDocument(repoId, path);

  // the error goes first: cached text must not outlive a deleted document
  if (error) {
    return error instanceof ApiError && error.status === 404 ? (
      <p style={s.message}>{t("preview.notFound")}</p>
    ) : (
      <ErrorState title={t("preview.loadError")} retryLabel={t("retry")} onRetry={() => refetch()} />
    );
  }
  if (!data) {
    return (
      <div role="progressbar" aria-label={t("loading")} style={s.skeletons}>
        <Skeleton height={20} />
        <Skeleton height={120} />
      </div>
    );
  }
  if (data.state === "too_large") {
    return <p style={s.message}>{t("preview.tooLarge", { limit: MAX_DOCUMENT_CHARS })}</p>;
  }
  return <Markdown imageLabel={t("preview.image")}>{data.text}</Markdown>;
}
