/* hooks/skills.ts — React Query hooks for the Skills page. */
"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type { Skill, SkillListItem } from "@devdigest/shared";

export function useSkills() {
  return useQuery({
    queryKey: ["skills"],
    queryFn: () => api.get<SkillListItem[]>("/skills"),
  });
}

export function useUpdateSkill() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: { enabled?: boolean } }) =>
      api.put<Skill>(`/skills/${id}`, patch),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["skills"] }),
  });
}
