/* hooks/skills.ts — React Query hooks for the Skills page. */
"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import type { AgentSkillLink, Skill, SkillImportPreview, SkillListItem } from "@devdigest/shared";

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

export function usePreviewSkillImport() {
  return useMutation({
    mutationFn: (file: { filename: string; content_base64: string }) =>
      api.post<SkillImportPreview>("/skills/import/preview", file),
  });
}

export function useImportSkill() {
  const invalidate = useInvalidateSkills();
  return useMutation({
    mutationFn: (draft: SkillDraft) => api.post<Skill>("/skills/import", draft),
    onSuccess: invalidate,
  });
}

export type SkillLinkInput = { skill_id: string; enabled: boolean };

export function useAgentSkillLinks(agentId: string) {
  return useQuery({
    queryKey: ["agent-skills", agentId],
    queryFn: () => api.get<AgentSkillLink[]>(`/agents/${agentId}/skills`),
  });
}

export function useSetAgentSkills() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ agentId, skills }: { agentId: string; skills: SkillLinkInput[] }) =>
      api.post<AgentSkillLink[]>(`/agents/${agentId}/skills`, { skills }),
    onSuccess: (_d, { agentId }) =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ["agent-skills", agentId] }),
        qc.invalidateQueries({ queryKey: ["agents"] }),
        qc.invalidateQueries({ queryKey: ["skills"] }),
      ]),
  });
}

export function useDeleteSkill() {
  const invalidate = useInvalidateSkills();
  return useMutation({
    mutationFn: (id: string) => api.del<void>(`/skills/${id}`),
    onSuccess: invalidate,
  });
}
