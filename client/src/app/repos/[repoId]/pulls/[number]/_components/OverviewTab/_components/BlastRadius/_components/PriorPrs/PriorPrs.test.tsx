import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { NextIntlClientProvider } from "next-intl";
import type { PriorPrs as PriorPrsData } from "@devdigest/shared";
import messages from "../../../../../../../../../../../../messages/en/blast.json";
import { PriorPrs } from "./PriorPrs";

let response: () => Promise<Response>;
const fetchMock = vi.fn(() => response());
const json = (b: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(b), { status, headers: { "content-type": "application/json" } }));

const HISTORY: PriorPrsData = {
  history: [
    {
      repo: "acme/api",
      pr_number: 470,
      title: "Add rate limit middleware",
      author: "ana",
      merged_at: "2026-12-01T10:00:00Z",
      files_overlap: ["src/middleware/ratelimit.ts"],
    },
    {
      repo: "upstream/api",
      pr_number: 12,
      title: "Initial routes",
      author: "bo",
      merged_at: "2026-06-01T10:00:00Z",
      files_overlap: ["src/routes.ts"],
    },
  ],
};

function renderPriorPrs() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <NextIntlClientProvider locale="en" messages={{ blast: messages }}>
        <PriorPrs prId="p1" headSha="h1" repoFullName="acme/api" />
      </NextIntlClientProvider>
    </QueryClientProvider>,
  );
  return screen.getByText("Prior PRs touching these files").closest("details")!;
}

function open(details: HTMLDetailsElement) {
  details.open = true;
  fireEvent(details, new Event("toggle"));
}

beforeEach(() => {
  response = () => json(HISTORY);
  fetchMock.mockClear();
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("PriorPrs", () => {
  it("asks GitHub for nothing until the section is opened", async () => {
    const details = renderPriorPrs();
    await new Promise((r) => setTimeout(r, 20));
    expect(fetchMock).not.toHaveBeenCalled();

    open(details);
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
  });

  it("lists the PRs with a count, links to each and names a repo other than this one", async () => {
    open(renderPriorPrs());

    const link = await screen.findByRole("link", { name: /#470 Add rate limit middleware/ });
    expect(link.getAttribute("href")).toBe("https://github.com/acme/api/pull/470");
    expect(screen.getByRole("link", { name: /#12 Initial routes/ }).getAttribute("href")).toBe(
      "https://github.com/upstream/api/pull/12",
    );
    expect(screen.getByText("2")).toBeTruthy();
    expect(screen.getByText(/upstream\/api/)).toBeTruthy();
    expect(screen.queryByText(/· acme\/api/)).toBeNull();
  });

  it("shows the server's reason and a way to Settings when GitHub is not configured", async () => {
    response = () => json({ error: { message: "GITHUB_TOKEN is not configured" } }, 500);
    open(renderPriorPrs());

    expect(await screen.findByText(/GITHUB_TOKEN is not configured/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open Settings" }).getAttribute("href")).toBe("/settings/api-keys");
  });

  it("says the sample found nothing when there are no PRs", async () => {
    response = () => json({ history: [] });
    open(renderPriorPrs());

    expect(await screen.findByText("No merged PRs among the last commits of these files.")).toBeTruthy();
  });
});
