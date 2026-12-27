import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { IntlProvider } from "@/test/intl";
import { RepoProvider } from "@/lib/repo-context";
import { ConfirmProvider } from "@/lib/confirm";
import { AppShell } from "./AppShell";

vi.mock("next/navigation", () => ({
  usePathname: () => "/repos/r1/context",
  useRouter: () => ({ push: vi.fn() }),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const renderShell = () => {
  vi.stubGlobal("fetch", () => new Promise(() => {}));
  render(
    <QueryClientProvider client={new QueryClient()}>
      <IntlProvider>
        <ConfirmProvider>
          <RepoProvider>
            <AppShell>content</AppShell>
          </RepoProvider>
        </ConfirmProvider>
      </IntlProvider>
    </QueryClientProvider>,
  );
};

it("the GLOBAL section opens Agent Performance (SPEC-06 AC-5)", () => {
  renderShell();
  const items = screen.getByText("GLOBAL").parentElement!;
  expect(within(items).getAllByRole("link").map((l) => [l.textContent, l.getAttribute("href")])).toEqual([
    ["Agent Performance", "/agent-performance"],
  ]);
});

describe("Project Context navigation item", () => {
  it("item links to active repo", () => {
    renderShell();

    const link = screen.getByRole("link", { name: "Project Context" });
    expect(link.getAttribute("href")).toBe("/repos/r1/context");
    // the sidebar marks the active item only visually
    expect((link.firstElementChild as HTMLElement).style.fontWeight).toBe("600");
    const other = screen.getByRole("link", { name: "Pull Requests" }).firstElementChild as HTMLElement;
    expect(other.style.fontWeight).toBe("500");
  });
});
