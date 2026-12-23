import type { IconName } from "@devdigest/ui";
import type { Risk } from "@devdigest/shared";

export const SEVERITY_META: Record<Risk["severity"], { icon: IconName; color: string }> = {
  high: { icon: "AlertOctagon", color: "var(--crit)" },
  medium: { icon: "AlertTriangle", color: "var(--warn)" },
  low: { icon: "Info", color: "var(--text-muted)" },
};

export const SEVERITY_ORDER: Record<Risk["severity"], number> = { high: 0, medium: 1, low: 2 };

/** Server error code → key under `brief.error`. */
export const ERROR_KEYS: Record<string, string> = {
  brief_no_api_key: "noApiKey",
  brief_provider_unavailable: "providerUnavailable",
  brief_invalid_answer: "invalidAnswer",
  brief_timeout: "timeout",
  brief_not_saved: "notSaved",
  brief_in_progress: "inProgress",
};
