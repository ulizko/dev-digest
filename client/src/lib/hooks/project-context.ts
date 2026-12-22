/* hooks/project-context.ts — React Query hooks for Project Context documents and attachments. */
"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type { DocumentAttachments, ProjectDocumentList, ProjectDocumentText } from "@devdigest/shared";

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

const agentDocumentsKey = (agentId: string, repoId: string) => [...projectContextKey(repoId), "agent", agentId];

export function useAgentDocuments(agentId: string, repoId: string) {
  return useQuery({
    queryKey: agentDocumentsKey(agentId, repoId),
    queryFn: () => api.get<DocumentAttachments>(`/agents/${agentId}/documents?repo_id=${repoId}`),
    staleTime: 0,
  });
}

/** Replaces the agent's whole attachment set for one repository. */
export function useSaveAgentDocuments(agentId: string, repoId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (paths: string[]) =>
      api.put<DocumentAttachments>(`/agents/${agentId}/documents`, { repo_id: repoId, paths }),
    onSuccess: (data) => qc.setQueryData(agentDocumentsKey(agentId, repoId), data),
    onError: () => qc.invalidateQueries({ queryKey: projectContextKey(repoId) }),
  });
}
