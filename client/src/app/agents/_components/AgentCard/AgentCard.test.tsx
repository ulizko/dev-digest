import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { Agent } from "@devdigest/shared";
import messages from "../../../../../messages/en/agents.json";
import common from "../../../../../messages/en/common.json";
import { ConfirmProvider } from "../../../../lib/confirm";

const deleteMutate = vi.fn();
vi.mock("../../../../lib/hooks/agents", () => ({ useDeleteAgent: () => ({ mutate: deleteMutate, isPending: false }) }));

import { AgentCard } from "./AgentCard";

afterEach(cleanup);

const AGENT: Agent = {
  id: "ag1",
  name: "Security Reviewer",
  description: "Flags secrets and injection",
  provider: "openai",
  model: "gpt-4.1",
  system_prompt: "You are a security reviewer.",
  output_schema: null,
  strategy: "single-pass",
  ci_fail_on: "critical",
  repo_intel: true,
  enabled: true,
  version: 1,
};

function renderWithIntl(ui: React.ReactElement) {
  const qc = new QueryClient();
  return render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ agents: messages, common }}>
        <ConfirmProvider>{ui}</ConfirmProvider>
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
}

describe("AgentCard (smoke)", () => {
  it("renders the agent name, model chip and skill count", () => {
    renderWithIntl(<AgentCard ag={AGENT} skillCount={3} />);
    expect(screen.getByText("Security Reviewer")).toBeInTheDocument();
    expect(screen.getByText("gpt-4.1")).toBeInTheDocument();
    expect(screen.getByText("3 skills")).toBeInTheDocument();
  });

  it("uses the singular for one skill", () => {
    renderWithIntl(<AgentCard ag={AGENT} skillCount={1} />);
    expect(screen.getByText("1 skill")).toBeInTheDocument();
  });

  it("falls back to a translated placeholder when description is empty", () => {
    renderWithIntl(<AgentCard ag={{ ...AGENT, description: "" }} />);
    expect(screen.getByText("No description")).toBeInTheDocument();
  });

  it("deletes only after confirming, without selecting the card", async () => {
    const onClick = vi.fn();
    renderWithIntl(<AgentCard ag={AGENT} onClick={onClick} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete agent" }));
    const dialog = await screen.findByRole("alertdialog", { name: 'Delete agent "Security Reviewer"?' });
    fireEvent.click(screen.getAllByRole("button", { name: "Delete agent" }).find((b) => dialog.contains(b))!);
    await vi.waitFor(() => expect(deleteMutate).toHaveBeenCalledWith(AGENT.id));
    expect(onClick).not.toHaveBeenCalled();
  });

  it("Cancel deletes nothing", async () => {
    deleteMutate.mockReset();
    renderWithIntl(<AgentCard ag={AGENT} />);
    fireEvent.click(screen.getByRole("button", { name: "Delete agent" }));
    fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
    await vi.waitFor(() => expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument());
    expect(deleteMutate).not.toHaveBeenCalled();
  });
});
