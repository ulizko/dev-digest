import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useRepoIntelStatus, useResyncRepoIntel } from "@/lib/hooks/repo-intel";

export function useReindex(repoId: string, prId: string | null) {
  const qc = useQueryClient();
  const resync = useResyncRepoIntel(repoId);
  const [since, setSince] = useState<string | null>(null);
  const { data: state } = useRepoIntelStatus(repoId, since !== null);

  useEffect(() => {
    if (since === null || !state || state.updatedAt === since) return;
    setSince(null);
    qc.invalidateQueries({ queryKey: ["pr-blast", prId] });
  }, [since, state, prId, qc]);

  const start = () => {
    if (!state) return;
    setSince(state.updatedAt);
    resync.mutate(undefined, { onError: () => setSince(null) });
  };

  return { start, ready: !!state, running: resync.isPending || since !== null };
}
