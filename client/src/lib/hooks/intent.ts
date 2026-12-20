"use client";

import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { PrIntentResponse } from "@devdigest/shared";
import { api } from "../api";

export const intentKey = (prId: string | null) => ["pr-intent", prId] as const;

export function usePrIntent(prId: string | null) {
  return useQuery({
    queryKey: intentKey(prId),
    queryFn: () => api.get<PrIntentResponse>(`/pulls/${prId}/intent`),
    enabled: !!prId,
  });
}

export function useRecomputeIntent(prId: string | null) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post<PrIntentResponse>(`/pulls/${prId}/intent`),
    onSuccess: (data) => qc.setQueryData(intentKey(prId), data),
  });
}

/** A review run recomputes the intent: refetch when runs start or finish, whichever tab is open. */
export function useRefreshIntentOnRun(prId: string | null, running: boolean) {
  const qc = useQueryClient();
  useEffect(() => {
    if (prId) qc.invalidateQueries({ queryKey: intentKey(prId) });
  }, [running, prId, qc]);
}
