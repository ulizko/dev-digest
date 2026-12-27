/** Calendar days as `YYYY-MM-DD`, both included. */
export interface DayRange {
  from: string;
  to: string;
}
export type Period = "1d" | "30d" | DayRange;

const PERIOD_KEYS = ["period", "from", "to"];

/** Local midnight, or null for a malformed or impossible day. */
export function parseDay(day: string): Date | null {
  const [, y, m, d] = (/^(\d{4})-(\d{2})-(\d{2})$/.exec(day) ?? []).map(Number);
  if (y === undefined || m === undefined || d === undefined) return null;
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d ? date : null;
}

/** Calendar arithmetic, because a day with a clock change is not 24 hours long. */
function dayAfter(day: Date): Date {
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
}

export function rangeError({ from, to }: DayRange): "missing" | "reversed" | null {
  const first = parseDay(from);
  const last = parseDay(to);
  if (!first || !last || dayAfter(last).getFullYear() > 9999) return "missing";
  return first > last ? "reversed" : null;
}

export function parsePeriod(search: URLSearchParams): { period: Period; invalid: boolean } {
  if (!PERIOD_KEYS.some((key) => search.has(key))) return { period: "30d", invalid: false };
  if (PERIOD_KEYS.some((key) => search.getAll(key).length > 1)) return { period: "30d", invalid: true };
  const period = search.get("period");
  const range = { from: search.get("from") ?? "", to: search.get("to") ?? "" };
  const ranged = search.has("from") || search.has("to");
  if (!ranged && (period === "1d" || period === "30d")) return { period, invalid: false };
  if (period === null && !rangeError(range)) return { period: range, invalid: false };
  return { period: "30d", invalid: true };
}

export function withPeriod(search: URLSearchParams, period: Period): URLSearchParams {
  const next = new URLSearchParams(search);
  PERIOD_KEYS.forEach((key) => next.delete(key));
  Object.entries(typeof period === "string" ? { period } : period).forEach(([key, value]) => next.set(key, value));
  return next;
}

/** The API takes moments, so a valid range becomes local midnights; the end is not included. */
export function toStatsQuery(period: Period): string {
  if (typeof period === "string") return `period=${period}`;
  const from = parseDay(period.from)!.toISOString();
  const to = dayAfter(parseDay(period.to)!).toISOString();
  return new URLSearchParams({ from, to }).toString();
}
