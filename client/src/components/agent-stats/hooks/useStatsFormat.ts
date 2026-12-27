"use client";

import { useFormatter, useTranslations } from "next-intl";
import { formatCost } from "@/lib/format-cost";
import { parseDay, type Period } from "../helpers";

/** Statistics as text, in the browser's time zone; a missing value is said, never shown as 0. */
export function useStatsFormat() {
  const t = useTranslations("agents.stats");
  const format = useFormatter();
  const { timeZone } = Intl.DateTimeFormat().resolvedOptions();
  return {
    cost: (usd: number | null) => (usd === null ? t("unknown") : formatCost(usd)),
    duration: (ms: number | null) =>
      ms === null ? t("unknown") : format.number(ms / 1000, { style: "unit", unit: "second", maximumFractionDigits: 1 }),
    rate: (rate: number | null) => (rate === null ? t("noDecisions") : format.number(rate, { style: "percent" })),
    moment: (iso: string) => format.dateTime(new Date(iso), { timeZone, dateStyle: "medium", timeStyle: "short" }),
    period: (period: Period, start: string, end: string) =>
      typeof period === "string"
        ? format.dateTimeRange(new Date(start), new Date(end), {
            timeZone,
            year: "numeric",
            month: "short",
            day: "numeric",
            hour: "numeric",
            minute: "2-digit",
            timeZoneName: "short",
          })
        : format.dateTimeRange(parseDay(period.from)!, parseDay(period.to)!, {
            timeZone,
            year: "numeric",
            month: "long",
            day: "numeric",
          }),
  };
}
