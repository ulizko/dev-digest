"use client";

import { useTranslations } from "next-intl";
import { ErrorState, Skeleton } from "@devdigest/ui";
import {
  type AttachmentOwner,
  useDocumentAttachments,
  useProjectDocuments,
  useSaveDocumentAttachments,
} from "@/lib/hooks/project-context";
import { useActiveRepo } from "@/lib/repo-context";
import { AttachmentEditor } from "./_components/AttachmentEditor";
import { s } from "./styles";

type Props = { owner: AttachmentOwner; ownerId: string };

export function ContextTab({ owner, ownerId }: Props) {
  const t = useTranslations("context");
  const { repoId } = useActiveRepo();
  if (!repoId) return <p style={s.noRepo}>{t("attach.noRepo")}</p>;
  return <RepoContextTab key={`${owner}:${ownerId}:${repoId}`} owner={owner} ownerId={ownerId} repoId={repoId} />;
}

function RepoContextTab({ owner, ownerId, repoId }: Props & { repoId: string }) {
  const t = useTranslations("context");
  const list = useProjectDocuments(repoId);
  const attachments = useDocumentAttachments(owner, ownerId, repoId);
  const save = useSaveDocumentAttachments(owner, ownerId, repoId);

  // the error goes first: a failed refetch keeps the old data, and saving it would overwrite the stored set
  if (list.isError || attachments.isError) {
    const retry = () => {
      list.refetch();
      attachments.refetch();
    };
    return (
      <ErrorState
        title={t("loadError.title")}
        body={t("attach.loadError")}
        retryLabel={t("retry")}
        onRetry={retry}
      />
    );
  }
  if (!list.data || !attachments.data) return <Skeleton height={160} />;
  return (
    <AttachmentEditor
      owner={owner}
      repoId={repoId}
      list={list.data}
      attachments={attachments.data}
      busy={save.isPending || list.isFetching || attachments.isFetching}
      onSave={save.mutate}
    />
  );
}
