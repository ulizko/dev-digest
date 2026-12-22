import { describe, it, expect, vi } from "vitest";
import React from "react";
import { renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

vi.mock("../api", () => ({
  api: { put: vi.fn(async () => ({})), del: vi.fn(async () => undefined), post: vi.fn(async () => ({})) },
}));

import { useDeleteSkill, useSetAgentSkills, useUpdateSkill } from "./skills";
import { useDeleteAgent } from "./agents";

function setup<T>(hook: () => T) {
  const qc = new QueryClient();
  const invalidated = vi.spyOn(qc, "invalidateQueries");
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={qc}>{children}</QueryClientProvider>
  );
  return { result: renderHook(hook, { wrapper }).result, keys: () => invalidated.mock.calls.map((c) => c[0]?.queryKey) };
}

describe("skill mutations refresh everything that shows skills", () => {
  it("toggling a skill refreshes skills, agent cards and agent skill tabs", async () => {
    const { result, keys } = setup(useUpdateSkill);
    await result.current.mutateAsync({ id: "s1", patch: { enabled: false } });
    expect(keys()).toEqual(expect.arrayContaining([["skills"], ["agents"], ["agent-skills"], ["agent-documents"]]));
  });

  it("changing an agent's skills refreshes the inherited documents of its Context tab", async () => {
    const { result, keys } = setup(useSetAgentSkills);
    await result.current.mutateAsync({ agentId: "a1", skills: [] });
    expect(keys()).toEqual(expect.arrayContaining([["agent-skills"], ["agent-documents"]]));
  });

  it("deleting an agent refreshes skill agent counts", async () => {
    const { result, keys } = setup(useDeleteAgent);
    await result.current.mutateAsync("a1");
    expect(keys()).toEqual(expect.arrayContaining([["agents"], ["skills"]]));
  });

  it("deleting a skill refreshes the same queries", async () => {
    const { result, keys } = setup(useDeleteSkill);
    await result.current.mutateAsync("s1");
    expect(keys()).toEqual(expect.arrayContaining([["skills"], ["agents"], ["agent-skills"], ["agent-documents"]]));
  });
});
