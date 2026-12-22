"use client";

import { useTranslations } from "next-intl";
import { ErrorState, Skeleton } from "@devdigest/ui";
import { useAgentDocuments, useProjectDocuments, useSaveAgentDocuments } from "@/lib/hooks/project-context";
import { useActiveRepo } from "@/lib/repo-context";
import { AttachmentEditor } from "./_components/AttachmentEditor";
import { s } from "./styles";

export function ContextTab({ agentId }: { agentId: string }) {
  const t = useTranslations("agents");
  const { repoId } = useActiveRepo();
  if (!repoId) return <p style={s.noRepo}>{t("context.noRepo")}</p>;
  return <RepoContextTab key={`${agentId}:${repoId}`} agentId={agentId} repoId={repoId} />;
}

function RepoContextTab({ agentId, repoId }: { agentId: string; repoId: string }) {
  const t = useTranslations("agents");
  const list = useProjectDocuments(repoId);
  const attachments = useAgentDocuments(agentId, repoId);
  const save = useSaveAgentDocuments(agentId, repoId);

  // the error goes first: a failed refetch keeps the old data, and saving it would overwrite the stored set
  if (list.isError || attachments.isError) {
    const retry = () => {
      list.refetch();
      attachments.refetch();
    };
    return (
      <ErrorState
        title={t("context.loadErrorTitle")}
        body={t("context.loadError")}
        retryLabel={t("context.retry")}
        onRetry={retry}
      />
    );
  }
  if (!list.data || !attachments.data) return <Skeleton height={160} />;
  return (
    <AttachmentEditor
      repoId={repoId}
      list={list.data}
      attachments={attachments.data}
      busy={save.isPending || list.isFetching || attachments.isFetching}
      onSave={save.mutate}
    />
  );
}
