import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import type { RunTrace } from "@devdigest/shared";
import { IntlProvider } from "@/test/intl";

// Mock the trace hooks so the drawer renders without a query client / SSE.
const TRACE: RunTrace = {
  config: { agent: "Security", version: "1", provider: "openai", model: "gpt-4.1", pr: 482, source: "local" },
  stats: { duration_ms: 8200, tokens_in: 12000, tokens_out: 1500, cost_usd: 0.06, findings: 2, grounding: "2/2 passed" },
  prompt_assembly: { system: "You are a reviewer.", skills: "### skill", memory: null, specs: null, user: "Review PR #482" },
  tool_calls: [{ tool: "review_file", args: "src/config.ts", meta: "single-pass", ms: 1200 }],
  raw_output: '{"verdict":"request_changes"}',
  memory_pulled: [{ pr: 471, text: "rate-limit public endpoints" }],
  specs_read: [],
  log: [
    { t: "00.10", kind: "info", msg: "Starting review with agent Security" },
    { t: "00.90", kind: "result", msg: "Citation grounding: 2/2 passed" },
  ],
};

vi.mock("../../../../../../../lib/hooks/trace", () => ({
  useRunTrace: () => ({ data: TRACE, isLoading: false }),
}));
vi.mock("../../../../../../../lib/hooks/reviews", () => ({
  useRunEvents: () => ({ events: [], running: false }),
}));

import RunTraceDrawer from "./RunTraceDrawer";

afterEach(cleanup);

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <IntlProvider>
      <div data-theme="dark">{ui}</div>
    </IntlProvider>,
  );
}

describe("A5 Run Trace drawer (smoke)", () => {
  it("renders the trace tabs and stats", () => {
    renderWithIntl(<RunTraceDrawer runId="r1" agentName="Security" prNumber={482} onClose={() => {}} />);
    expect(screen.getByText("Configuration")).toBeInTheDocument();
    expect(screen.getByText("Stats")).toBeInTheDocument();
    expect(screen.getByText("2/2 passed")).toBeInTheDocument();
    expect(screen.getByText("Tool calls")).toBeInTheDocument();
  });

  it("shows the run cost in the COST stat", () => {
    renderWithIntl(<RunTraceDrawer runId="r1" agentName="Security" prNumber={482} onClose={() => {}} />);
    expect(screen.getByText("COST").nextElementSibling).toHaveTextContent("$0.060");
  });

  it("shows — for a trace persisted before cost tracking", () => {
    const { cost_usd, ...legacyStats } = TRACE.stats;
    TRACE.stats = legacyStats;
    try {
      renderWithIntl(<RunTraceDrawer runId="r1" agentName="Security" prNumber={482} onClose={() => {}} />);
      expect(screen.getByText("COST").nextElementSibling).toHaveTextContent("—");
    } finally {
      TRACE.stats = { ...legacyStats, cost_usd };
    }
  });

  it("estimates tokens for each prompt block", () => {
    renderWithIntl(<RunTraceDrawer runId="r1" agentName="Security" prNumber={482} onClose={() => {}} />);
    fireEvent.click(screen.getByText("Prompt assembly"));
    const skillsRow = screen.getByText("Skills (dynamic)").parentElement!;
    expect(skillsRow).toHaveTextContent("≈ 3 tokens");
  });

  it("shows the PR intent block when the trace has one", () => {
    TRACE.prompt_assembly = { ...TRACE.prompt_assembly, intent: "## PR intent (confidence: high)" };
    try {
      renderWithIntl(<RunTraceDrawer runId="r1" agentName="Security" prNumber={482} onClose={() => {}} />);
      fireEvent.click(screen.getByText("Prompt assembly"));
      expect(screen.getByText("PR intent (dynamic)")).toBeInTheDocument();
    } finally {
      TRACE.prompt_assembly = { ...TRACE.prompt_assembly, intent: null };
    }
  });

  const renderDrawer = () =>
    renderWithIntl(<RunTraceDrawer runId="r1" agentName="Security" prNumber={482} onClose={() => {}} />);
  const specsRead = () => screen.getByText("Specs read").parentElement!;
  const withTrace = (patch: Partial<RunTrace>, check: () => void) => {
    const before = { ...TRACE };
    Object.assign(TRACE, patch);
    try {
      renderDrawer();
      check();
    } finally {
      delete TRACE.documents;
      delete TRACE.skipped_documents;
      Object.assign(TRACE, before);
    }
  };

  it("lists the added documents in prompt order with their tokens", () => {
    const documents = [
      { path: "specs/z.md", tokens: 1200 },
      { path: "docs/a.md", tokens: 1 },
    ];
    withTrace({ documents, specs_read: documents.map((d) => d.path) }, () => {
      expect(specsRead()).toHaveTextContent("specs/z.md≈ 1,200 tokensdocs/a.md≈ 1 token");
      expect(specsRead()).not.toHaveTextContent("skipped");
    });
  });

  it.each([
    ["a trace from before attached documents", {}],
    ["a run without documents", { documents: [], skipped_documents: [] }],
  ])('shows "none" for %s', (_, patch) => {
    withTrace(patch, () => expect(specsRead()).toHaveTextContent(/^Specs readnone$/));
  });

  it("names the skill only for a skipped document that was inherited", () => {
    const skipped_documents = [
      { path: "docs/gone.md", reason: "not_found" as const, skill: "api-rubric" },
      { path: "docs/own.md", reason: "not_found" as const },
    ];
    withTrace({ documents: [], skipped_documents }, () =>
      expect(specsRead()).toHaveTextContent(
        /^Specs readnoneskippeddocs\/gone.mdNot foundfrom skill api-rubricskippeddocs\/own.mdNot found$/,
      ),
    );
  });

  it('shows "none" plus every skipped document with its reason', () => {
    const skipped_documents = [
      { path: "docs/gone.md", reason: "not_found" as const },
      { path: "docs/huge.md", reason: "too_large" as const },
    ];
    withTrace({ documents: [], skipped_documents }, () =>
      expect(specsRead()).toHaveTextContent(
        /^Specs readnoneskippeddocs\/gone.mdNot foundskippeddocs\/huge.mdToo large \(over 50,000 characters\)$/,
      ),
    );
  });

  it("labels, expands and copies the project context block as sent", () => {
    const specs = '<untrusted source="spec-1">\npath: docs/a.md\n\nRule.\n</untrusted>';
    const writeText = vi.fn(() => Promise.resolve());
    Object.assign(navigator, { clipboard: { writeText } });
    withTrace({ prompt_assembly: { ...TRACE.prompt_assembly, specs } }, () => {
      fireEvent.click(screen.getByText("Prompt assembly"));
      const head = screen.getByText("Project context — attached specs (untrusted)").parentElement!;
      fireEvent.click(head);
      expect(head.nextElementSibling?.textContent).toBe(specs);
      fireEvent.click(within(head).getByRole("button", { name: "Copy" }));
      expect(writeText).toHaveBeenCalledWith(specs);
    });
  });

  it("switches to the live log tab", () => {
    renderWithIntl(<RunTraceDrawer runId="r1" agentName="Security" prNumber={482} onClose={() => {}} />);
    fireEvent.click(screen.getByText("log"));
    // LiveLogStream renders its filter input
    expect(screen.getByPlaceholderText("Filter log…")).toBeInTheDocument();
  });
});
