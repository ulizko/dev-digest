import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { SkillListItem } from "@devdigest/shared";
import messages from "../../../../../messages/en/skills.json";

const skillsQuery = { data: undefined as SkillListItem[] | undefined, isLoading: false, isError: false, refetch: vi.fn() };
const mutate = vi.fn();

vi.mock("../../../../lib/hooks/skills", () => ({
  useSkills: () => skillsQuery,
  useUpdateSkill: () => ({ mutate }),
}));
vi.mock("../../../../components/app-shell", () => ({
  AppShell: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));

import { SkillsListView } from "./SkillsListView";

const skill = (id: string, name: string, body: string): SkillListItem => ({
  id,
  name,
  description: `Use when ${name}.`,
  type: "rubric",
  source: "manual",
  body,
  enabled: true,
  version: 1,
  evidence_files: null,
  agent_count: 0,
});

function renderView() {
  render(
    <NextIntlClientProvider locale="en" messages={{ skills: messages }}>
      <SkillsListView />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  Object.assign(skillsQuery, { data: undefined, isLoading: false, isError: false, refetch: vi.fn() });
  mutate.mockReset();
});
afterEach(cleanup);

describe("SkillsListView", () => {
  it("shows a skeleton while loading", () => {
    skillsQuery.isLoading = true;
    renderView();
    expect(screen.getByTestId("skills-skeleton")).toBeInTheDocument();
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
  });

  it("shows an error with a working retry", () => {
    skillsQuery.isError = true;
    renderView();
    expect(screen.getByText("Could not load skills.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /retry/i }));
    expect(skillsQuery.refetch).toHaveBeenCalled();
  });

  it("shows the empty state without an import call to action", () => {
    skillsQuery.data = [];
    renderView();
    expect(screen.getByText("No skills yet")).toBeInTheDocument();
    expect(screen.queryByText(/import/i)).not.toBeInTheDocument();
  });

  it("renders a card per skill and toggles through the mutation", () => {
    skillsQuery.data = [skill("a", "edge-cases", "# Edge"), skill("b", "flaky-tests", "# Flaky")];
    renderView();
    const switches = screen.getAllByRole("switch");
    expect(switches).toHaveLength(2);
    fireEvent.click(switches[0]!);
    expect(mutate).toHaveBeenCalledWith({ id: "a", patch: { enabled: false } });
  });

  it("opens the preview drawer with the body and closes it", () => {
    skillsQuery.data = [skill("a", "edge-cases", "Check the empty list case.")];
    renderView();
    fireEvent.click(screen.getByText("edge-cases"));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText("Check the empty list case.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});
