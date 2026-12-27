"use client";

import React from "react";
import { useTranslations } from "next-intl";
import { Button } from "@devdigest/ui";
import { rangeError, type DayRange, type Period } from "../../helpers";
import { s } from "../../styles";

export function PeriodPicker({ period, onApply }: { period: Period; onApply: (period: Period) => void }) {
  const t = useTranslations("agents.stats.period");
  const [draft, setDraft] = React.useState<DayRange | null>(null);
  const [error, setError] = React.useState<"missing" | "reversed" | null>(null);
  const errorId = React.useId();
  const applied = typeof period === "string" ? null : period;
  const range = draft ?? applied;

  const apply = (next: Period) => {
    setDraft(null);
    setError(null);
    onApply(next);
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!range) return;
    const problem = rangeError(range);
    if (problem) setError(problem);
    else apply(range);
  };
  const option = (selected: boolean) =>
    ({ kind: "tertiary", size: "sm", active: selected, "aria-pressed": selected, icon: selected ? "Check" : undefined }) as const;

  return (
    <div style={s.picker}>
      <div role="group" aria-label={t("label")} style={s.options}>
        {(["1d", "30d"] as const).map((key) => (
          <Button key={key} {...option(period === key)} onClick={() => apply(key)}>
            {t(key)}
          </Button>
        ))}
        <Button {...option(!!applied)} aria-expanded={!!range} onClick={() => setDraft(range ?? { from: "", to: "" })}>
          {t("custom")}
        </Button>
      </div>
      {range && (
        <form noValidate onSubmit={submit} style={s.range}>
          {(["from", "to"] as const).map((key) => (
            <label key={key} style={s.day}>
              {t(key)}
              <input
                type="date"
                value={range[key]}
                onChange={(e) => setDraft({ ...range, [key]: e.target.value })}
                aria-invalid={!!error}
                aria-describedby={error ? errorId : undefined}
                style={s.dayInput}
              />
            </label>
          ))}
          <Button type="submit" size="sm">
            {t("apply")}
          </Button>
          {error && (
            <span id={errorId} role="alert" style={s.rangeError}>
              {t(`errors.${error}`)}
            </span>
          )}
        </form>
      )}
    </div>
  );
}
