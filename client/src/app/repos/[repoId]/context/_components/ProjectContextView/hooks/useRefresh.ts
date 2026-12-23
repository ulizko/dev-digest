import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@/lib/api";
import { projectContextKey } from "@/lib/hooks/project-context";
import { useResyncRepoIntel, useResyncStatus } from "@/lib/hooks/repo-intel";
import { REFRESH_TIMEOUT_MS } from "../constants";

export type RefreshPhase = "idle" | "running" | "updated" | "not_updated" | "unconfirmed";

export function useRefresh(repoId: string): { start: () => void; phase: RefreshPhase; reason?: string } {
  const qc = useQueryClient();
  const resync = useResyncRepoIntel(repoId);
  const [timedOut, setTimedOut] = useState(false);
  const jobId = !timedOut && resync.data?.state === "running" ? (resync.data.id ?? null) : null;
  const poll = useResyncStatus(repoId, jobId);

  const status = poll.data ?? resync.data;
  let phase: RefreshPhase;
  let reason = status?.reason;
  if (resync.isIdle) phase = "idle";
  else if (timedOut) phase = "unconfirmed";
  else if (resync.error) {
    // no HTTP answer: the job may have started anyway
    const unanswered = resync.error instanceof ApiError && resync.error.status === 0;
    phase = unanswered ? "unconfirmed" : "not_updated";
    reason = resync.error.message;
  } else phase = status?.state ?? "running";

  const running = phase === "running";
  useEffect(() => {
    if (!running) return;
    const timer = setTimeout(() => setTimedOut(true), REFRESH_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [running]);

  useEffect(() => {
    if (phase === "updated") qc.invalidateQueries({ queryKey: projectContextKey(repoId) });
  }, [phase, qc, repoId]);

  const start = () => {
    setTimedOut(false);
    resync.mutate();
  };

  return { start, phase, reason };
}
