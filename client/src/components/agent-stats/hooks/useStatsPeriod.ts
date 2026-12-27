"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { parsePeriod, withPeriod, type Period } from "../helpers";

/** The period kept in the page address; the other parameters stay. */
export function useStatsPeriod() {
  const router = useRouter();
  const search = useSearchParams();
  return {
    ...parsePeriod(search),
    apply: (period: Period) => router.replace(`?${withPeriod(search, period)}`),
  };
}
