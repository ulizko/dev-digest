"use client";

import { useQuery } from "@tanstack/react-query";
import type { BlastRadiusResponse, PriorPrs } from "@devdigest/shared";
import { api } from "../api";

export function usePrBlast(prId: string | null) {
  return useQuery({
    queryKey: ["pr-blast", prId],
    queryFn: () => api.get<BlastRadiusResponse>(`/pulls/${prId}/blast`),
    enabled: !!prId,
  });
}

export function usePrHistory(prId: string | null, headSha: string, enabled: boolean) {
  return useQuery({
    queryKey: ["pr-history", prId, headSha],
    queryFn: () => api.get<PriorPrs>(`/pulls/${prId}/history`),
    enabled: enabled && !!prId,
    staleTime: 10 * 60_000,
  });
}
