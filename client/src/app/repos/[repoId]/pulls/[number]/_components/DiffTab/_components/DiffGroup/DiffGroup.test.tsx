import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { DiffGroup } from "./DiffGroup";

afterEach(cleanup);

function renderGroup(props: Partial<React.ComponentProps<typeof DiffGroup>> = {}) {
  render(
    <DiffGroup
      color="red"
      label="Docs"
      description="Explains the change"
      filesCountLabel="2 files"
      filesWithFindings={null}
      defaultOpen={false}
      {...props}
    >
      <div>group body</div>
    </DiffGroup>,
  );
}

describe("DiffGroup", () => {
  it("hides children while collapsed and shows them after a click", () => {
    renderGroup();
    expect(screen.queryByText("group body")).toBeNull();
    fireEvent.click(screen.getByRole("button", { expanded: false }));
    expect(screen.getByText("group body")).toBeTruthy();
  });

  it("renders the findings count only when it is not null", () => {
    renderGroup();
    expect(screen.queryByText(/●/)).toBeNull();
    cleanup();
    renderGroup({ filesWithFindings: 3, findingsLabel: "3 files with findings" });
    expect(screen.getByLabelText("3 files with findings").textContent).toContain("3");
  });
});
