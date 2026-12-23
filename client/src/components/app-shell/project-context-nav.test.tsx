import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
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

describe("Project Context navigation item", () => {
  it("item links to active repo", () => {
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

    const link = screen.getByRole("link", { name: "Project Context" });
    expect(link.getAttribute("href")).toBe("/repos/r1/context");
    // the sidebar marks the active item only visually
    expect((link.firstElementChild as HTMLElement).style.fontWeight).toBe("600");
    const other = screen.getByRole("link", { name: "Pull Requests" }).firstElementChild as HTMLElement;
    expect(other.style.fontWeight).toBe("500");
  });
});
