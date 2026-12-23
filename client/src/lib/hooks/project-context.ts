/* hooks/project-context.ts — React Query hooks for Project Context documents and attachments. */
"use client";

import { type QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type { AgentAttachments, DocumentAttachments, ProjectDocumentList, ProjectDocumentText } from "@devdigest/shared";

export const projectContextKey = (repoId: string) => ["project-context", repoId];

export function useProjectDocuments(repoId: string) {
  return useQuery({
    queryKey: [...projectContextKey(repoId), "list"],
    queryFn: () => api.get<ProjectDocumentList>(`/repos/${repoId}/context`),
    // states and agent counts change on a resync, a save or a deleted agent
    staleTime: 0,
  });
}

export function useProjectDocument(repoId: string, path: string | null) {
  return useQuery({
    queryKey: [...projectContextKey(repoId), "document", path],
    queryFn: () =>
      api.get<ProjectDocumentText>(`/repos/${repoId}/context/document?path=${encodeURIComponent(path!)}`),
    enabled: path !== null,
    // the app default of 30 s would show a changed or deleted document from the cache
    staleTime: 0,
  });
}

export type AttachmentOwner = "agent" | "skill";

/** A skill's answer has no inherited documents. */
type Attachments = DocumentAttachments & Partial<Pick<AgentAttachments, "inherited">>;

const documentsKey = (owner: AttachmentOwner, ownerId: string, repoId: string) => [
  `${owner}-documents`,
  ownerId,
  repoId,
];

/** Invalidating alone does not restart a first load, so its answer could predate the change. */
export async function refreshAgentDocuments(qc: QueryClient) {
  const queryKey = ["agent-documents"];
  await qc.cancelQueries({ queryKey });
  await qc.invalidateQueries({ queryKey });
}

export function useDocumentAttachments(owner: AttachmentOwner, ownerId: string, repoId: string) {
  return useQuery({
    queryKey: documentsKey(owner, ownerId, repoId),
    queryFn: () => api.get<Attachments>(`/${owner}s/${ownerId}/documents?repo_id=${repoId}`),
    staleTime: 0,
  });
}

/** Replaces the owner's whole attachment set for one repository. */
export function useSaveDocumentAttachments(owner: AttachmentOwner, ownerId: string, repoId: string) {
  const qc = useQueryClient();
  const queryKey = documentsKey(owner, ownerId, repoId);
  return useMutation({
    mutationFn: (paths: string[]) =>
      api.put<Attachments>(`/${owner}s/${ownerId}/documents`, { repo_id: repoId, paths }),
    onSuccess: (data) => {
      qc.setQueryData(queryKey, data);
      if (owner === "skill") void refreshAgentDocuments(qc);
    },
    onError: () =>
      Promise.all(
        [queryKey, projectContextKey(repoId)].map((key) => qc.invalidateQueries({ queryKey: key })),
      ),
  });
}
