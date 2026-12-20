"use client";

import { useEffect, useRef } from "react";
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

/** Reviews written by a run finish outside the Findings tab too: refetch them when the run stops. */
export function useRefreshReviewsOnRun(prId: string | null, running: boolean) {
  const qc = useQueryClient();
  const wasRunning = useRef(running);
  useEffect(() => {
    if (wasRunning.current && !running && prId) qc.invalidateQueries({ queryKey: ["reviews", prId] });
    wasRunning.current = running;
  }, [running, prId, qc]);
}

/** A review run recomputes the intent: refetch when runs start or finish, whichever tab is open. */
export function useRefreshIntentOnRun(prId: string | null, running: boolean) {
  const qc = useQueryClient();
  useEffect(() => {
    if (prId) qc.invalidateQueries({ queryKey: intentKey(prId) });
  }, [running, prId, qc]);
}
