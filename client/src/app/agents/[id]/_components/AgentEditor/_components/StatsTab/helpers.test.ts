import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { parsePeriod, rangeError, toStatsQuery, withPeriod } from "./helpers";

const parse = (query: string) => parsePeriod(new URLSearchParams(query));

beforeAll(() => {
  vi.stubEnv("TZ", "America/New_York");
  expect(new Date("2026-12-01T00:00:00Z").getHours()).toBe(19);
});
afterAll(() => {
  vi.unstubAllEnvs();
});

describe("parsePeriod", () => {
  it("applies 30 days without a notice when the address has no period", () => {
    expect(parse("tab=stats")).toEqual({ period: "30d", invalid: false });
  });

  it("reads each kind of period", () => {
    expect(parse("period=1d")).toEqual({ period: "1d", invalid: false });
    expect(parse("period=30d")).toEqual({ period: "30d", invalid: false });
    expect(parse("from=2026-12-01&to=2026-12-05")).toEqual({
      period: { from: "2026-12-01", to: "2026-12-05" },
      invalid: false,
    });
  });

  it.each([
    "period=7d",
    "period=",
    "from=2026-12-01",
    "to=2026-12-01",
    "from=2026-12-01&to=",
    "from=1.12.2026&to=2026-12-05",
    "from=2026-02-30&to=2026-12-05",
    "from=0050-01-01&to=2026-12-05",
    "from=2026-12-05&to=2026-12-01",
    "from=2026-12-01&to=9999-12-31",
    "period=1d&from=2026-12-01&to=2026-12-05",
    "period=1d&period=7d",
  ])("applies 30 days and reports an invalid address: %s", (query) => {
    expect(parse(query)).toEqual({ period: "30d", invalid: true });
  });
});

describe("rangeError", () => {
  it("tells a missing day from a reversed range", () => {
    expect(rangeError({ from: "", to: "2026-12-05" })).toBe("missing");
    expect(rangeError({ from: "2026-12-05", to: "" })).toBe("missing");
    expect(rangeError({ from: "2026-12-05", to: "2026-12-01" })).toBe("reversed");
    expect(rangeError({ from: "2026-12-05", to: "2026-12-05" })).toBeNull();
  });
});

describe("withPeriod", () => {
  it("keeps the other parameters and drops the previous period", () => {
    const range = { from: "2026-12-01", to: "2026-12-05" };
    expect(withPeriod(new URLSearchParams("tab=stats&period=1d"), range).toString()).toBe(
      "tab=stats&from=2026-12-01&to=2026-12-05",
    );
    expect(withPeriod(new URLSearchParams("tab=stats&from=2026-12-01&to=2026-12-05"), "30d").toString()).toBe(
      "tab=stats&period=30d",
    );
  });
});

describe("toStatsQuery", () => {
  it("passes a named period on", () => {
    expect(toStatsQuery("1d")).toBe("period=1d");
  });

  it.each([
    ["one day", "2026-12-05", "2026-12-05", "2026-12-05T05:00:00.000Z", "2026-12-06T05:00:00.000Z"],
    ["the 23-hour day", "2026-03-08", "2026-03-08", "2026-03-08T05:00:00.000Z", "2026-03-09T04:00:00.000Z"],
    ["the 25-hour day", "2026-11-01", "2026-11-01", "2026-11-01T04:00:00.000Z", "2026-11-02T05:00:00.000Z"],
    ["a month end", "2026-10-31", "2026-11-30", "2026-10-31T04:00:00.000Z", "2026-12-01T05:00:00.000Z"],
  ])("asks for whole local days: %s", (_name, from, to, start, end) => {
    const query = new URLSearchParams(toStatsQuery({ from, to }));
    expect(Object.fromEntries(query)).toEqual({ from: start, to: end });
  });
});
