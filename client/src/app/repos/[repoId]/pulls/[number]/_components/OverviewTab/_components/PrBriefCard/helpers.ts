import type { ReviewRecord } from "@devdigest/shared";
import { ApiError } from "@/lib/api";
import { ERROR_KEYS } from "./constants";

/** The lowest score among the latest review of each agent; the newest wins a tie. */
export function bannerReview(reviews: ReviewRecord[]): (ReviewRecord & { score: number }) | null {
  const latest = new Map<string, ReviewRecord>();
  const newestFirst = [...reviews].sort((a, b) => b.created_at.localeCompare(a.created_at));
  for (const r of newestFirst) {
    const agent = r.agent_id ?? "";
    if (r.kind === "review" && !latest.has(agent)) latest.set(agent, r);
  }
  let worst: (ReviewRecord & { score: number }) | null = null;
  for (const r of latest.values()) {
    if (r.score === null) continue;
    const lower = !worst || r.score < worst.score || (r.score === worst.score && r.created_at > worst.created_at);
    if (lower) worst = { ...r, score: r.score };
  }
  return worst;
}

export function errorKey(error: unknown): string {
  if (!(error instanceof ApiError)) return "general";
  if (error.status === 429) return "tooManyRequests";
  return ERROR_KEYS[error.code ?? ""] ?? "general";
}
