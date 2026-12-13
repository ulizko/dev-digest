/* hooks/conventions.ts — React Query hooks for the Conventions page. */
"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type { ConventionCandidate, ConventionUpdate, Skill } from "@devdigest/shared";
import { useInvalidateSkills } from "./skills";

const key = (repoId: string) => ["conventions", repoId];

export function useConventions(repoId: string) {
  return useQuery({
    queryKey: key(repoId),
    queryFn: () => api.get<ConventionCandidate[]>(`/repos/${repoId}/conventions`),
  });
}

export function useExtractConventions(repoId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<ConventionCandidate[]>(`/repos/${repoId}/conventions/extract`),
    onSuccess: (list) => qc.setQueryData(key(repoId), list),
  });
}

export function useUpdateConvention(repoId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: ConventionUpdate }) =>
      api.patch<ConventionCandidate>(`/repos/${repoId}/conventions/${id}`, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: key(repoId) }),
  });
}

export function useRejectConvention(repoId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api.del<{ deleted: string }>(`/repos/${repoId}/conventions/${id}`),
    onSuccess: () => qc.invalidateQueries({ queryKey: key(repoId) }),
  });
}

export function useCreateConventionSkill(repoId: string) {
  const invalidate = useInvalidateSkills();
  return useMutation({
    mutationFn: (input: { name: string; description: string; body: string }) =>
      api.post<Skill>(`/repos/${repoId}/conventions/skill`, input),
    onSuccess: invalidate,
  });
}
