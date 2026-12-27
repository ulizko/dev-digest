"use client";

import React from "react";
import { useTranslations } from "next-intl";
import type { UseQueryResult } from "@tanstack/react-query";
import { ErrorState, Skeleton } from "@devdigest/ui";
import { PeriodPicker } from "./_components/PeriodPicker";
import { useStatsFormat, type useStatsPeriod } from "./hooks";
import { s } from "./styles";

/** Period choice plus loading, error and the shown period; `children` renders only current data. */
export function StatsFrame<T extends { period_start: string; period_end: string }>({
  period: { period, invalid, apply },
  query: { data, isFetching, isError, refetch },
  excludedRuns,
  children,
}: {
  period: ReturnType<typeof useStatsPeriod>;
  query: UseQueryResult<T>;
  excludedRuns: (data: T) => number;
  children: (data: T) => React.ReactNode;
}) {
  const t = useTranslations("agents.stats");
  const format = useStatsFormat();
  return (
    <div style={s.wrap}>
      <PeriodPicker period={period} onApply={apply} />
      {invalid && <div style={s.notice}>{t("period.invalidAddress")}</div>}
      {isFetching ? (
        <div role="status" aria-label={t("loading")} style={s.grid}>
          {Array.from({ length: 6 }, (_, i) => (
            <Skeleton key={i} height={96} />
          ))}
        </div>
      ) : isError || !data ? (
        <ErrorState title={t("errorTitle")} body={t("errorBody")} retryLabel={t("retry")} onRetry={() => refetch()} />
      ) : (
        <>
          <div style={s.meta}>
            <span>{format.period(period, data.period_start, data.period_end)}</span>
            <span>{t("excluded", { count: excludedRuns(data) })}</span>
          </div>
          {children(data)}
        </>
      )}
    </div>
  );
}
