/* hooks/project-context.ts — React Query hooks for the Project Context page. */
"use client";

import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import type { ProjectDocumentList, ProjectDocumentText } from "@devdigest/shared";

export const projectContextKey = (repoId: string) => ["project-context", repoId];

export function useProjectDocuments(repoId: string) {
  return useQuery({
    queryKey: [...projectContextKey(repoId), "list"],
    queryFn: () => api.get<ProjectDocumentList>(`/repos/${repoId}/context`),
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
