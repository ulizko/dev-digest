import { describe, it, expect, vi } from "vitest";
import React from "react";
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("../api", () => ({ api: { get: vi.fn(), post: vi.fn() } }));

import { useRefreshIntentOnRun } from "./intent";

describe("useRefreshIntentOnRun", () => {
  it("refetches the intent when a run starts and when it finishes", () => {
    const qc = new QueryClient();
    const invalidated = vi.spyOn(qc, "invalidateQueries");
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={qc}>{children}</QueryClientProvider>
    );
    const { rerender } = renderHook(({ running }) => useRefreshIntentOnRun("p1", running), {
      wrapper,
      initialProps: { running: false },
    });
    rerender({ running: true });
    rerender({ running: true });
    rerender({ running: false });

    const keys = invalidated.mock.calls.map((c) => c[0]?.queryKey);
    expect(keys).toEqual([
      ["pr-intent", "p1"],
      ["pr-intent", "p1"],
      ["pr-intent", "p1"],
    ]);
  });
});
