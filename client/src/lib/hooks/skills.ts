/* hooks/skills.ts — React Query hooks for the Skills page. */
"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type { Skill, SkillListItem } from "@devdigest/shared";

export type SkillDraft = Pick<Skill, "name" | "description" | "type" | "body">;
export type SkillPatch = Partial<SkillDraft> & { enabled?: boolean };

export function useSkills() {
  return useQuery({
    queryKey: ["skills"],
    queryFn: () => api.get<SkillListItem[]>("/skills"),
  });
}

function useInvalidateSkills() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ["skills"] });
}

export function useCreateSkill() {
  const invalidate = useInvalidateSkills();
  return useMutation({
    mutationFn: (draft: SkillDraft) => api.post<Skill>("/skills", draft),
    onSuccess: invalidate,
  });
}

export function useUpdateSkill() {
  const invalidate = useInvalidateSkills();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: SkillPatch }) => api.put<Skill>(`/skills/${id}`, patch),
    onSuccess: invalidate,
  });
}

export function useDeleteSkill() {
  const invalidate = useInvalidateSkills();
  return useMutation({
    mutationFn: (id: string) => api.del<void>(`/skills/${id}`),
    onSuccess: invalidate,
  });
}
