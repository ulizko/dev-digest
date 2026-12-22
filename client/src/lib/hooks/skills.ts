/* hooks/skills.ts — React Query hooks for the Skills page. */
"use client";

import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import { refreshAgentDocuments } from "./project-context";
import type { AgentSkillLink, Skill, SkillImportPreview, SkillListItem, SkillVersion } from "@devdigest/shared";

export type SkillDraft = Pick<Skill, "name" | "description" | "type" | "body">;
export type SkillPatch = Partial<SkillDraft> & { enabled?: boolean };

export function useSkills() {
  return useQuery({
    queryKey: ["skills"],
    queryFn: () => api.get<SkillListItem[]>("/skills"),
  });
}

export function useSkill(id: string) {
  return useQuery({
    queryKey: ["skills", id],
    queryFn: () => api.get<Skill>(`/skills/${id}`),
  });
}

export function useSkillVersions(id: string) {
  return useQuery({
    queryKey: ["skills", id, "versions"],
    queryFn: () => api.get<SkillVersion[]>(`/skills/${id}/versions`),
  });
}

export function useRestoreSkillVersion() {
  const invalidate = useInvalidateSkills();
  return useMutation({
    mutationFn: ({ id, version }: { id: string; version: number }) =>
      api.post<Skill>(`/skills/${id}/versions/${version}/restore`),
    onSuccess: invalidate,
  });
}

/** Skill changes move counts on skill and agent cards and the agents' Skills and Context tabs. */
export function useInvalidateSkills() {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      ...[["skills"], ["agents"], ["agent-skills"]].map((queryKey) => qc.invalidateQueries({ queryKey })),
      refreshAgentDocuments(qc),
    ]);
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
  const invalidate = useInvalidateSkills();
  return useMutation({
    mutationFn: ({ agentId, skills }: { agentId: string; skills: SkillLinkInput[] }) =>
      api.post<AgentSkillLink[]>(`/agents/${agentId}/skills`, { skills }),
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
