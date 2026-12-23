"use client";

import { useMutation, useMutationState, useQuery, useQueryClient } from "@tanstack/react-query";
import type { PrBriefResponse } from "@devdigest/shared";
import { api } from "../api";

/** The head commit is part of the key, so a new commit refetches `outdated`. */
export function usePrBrief(prId: string | null, headSha: string) {
  return useQuery({
    queryKey: ["pr-brief", prId, headSha],
    queryFn: () => api.get<PrBriefResponse>(`/pulls/${prId}/brief`),
    enabled: !!prId,
    placeholderData: (previous, previousQuery) => (previousQuery?.queryKey[1] === prId ? previous : undefined),
  });
}

/** State comes from the mutation cache, so a long generation survives a tab change. */
export function useGenerateBrief(prId: string | null) {
  const qc = useQueryClient();
  const mutationKey = ["generate-brief", prId];
  const { mutate } = useMutation({
    mutationKey,
    mutationFn: () => api.post<PrBriefResponse>(`/pulls/${prId}/brief`),
    // The answer is never cached: a late one could hide a newer "outdated".
    onSettled: async () => {
      await qc.cancelQueries({ queryKey: ["pr-brief", prId] });
      await qc.invalidateQueries({ queryKey: ["pr-brief", prId] });
    },
  });
  const states = useMutationState({ filters: { mutationKey, exact: true }, select: (m) => m.state });
  const last = states[states.length - 1];
  return {
    generate: () => mutate(),
    pending: last?.status === "pending",
    error: last?.status === "error" ? last.error : null,
  };
}
