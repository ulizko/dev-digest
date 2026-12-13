import { describe, it, expect, afterEach, vi } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import common from "../../messages/en/common.json";

const nav = vi.hoisted(() => ({ pathname: "/agents" }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.pathname }));

import { ConfirmProvider, useConfirm } from "./confirm";

afterEach(cleanup);

function Trigger({ onResult }: { onResult: (ok: boolean) => void }) {
  const confirm = useConfirm();
  return (
    <button onClick={async () => onResult(await confirm({ title: "Delete it?", confirmLabel: "Delete" }))}>Open</button>
  );
}

function renderApp(onResult: (ok: boolean) => void) {
  const ui = () => (
    <NextIntlClientProvider locale="en" messages={{ common }}>
      <ConfirmProvider>
        <Trigger onResult={onResult} />
      </ConfirmProvider>
    </NextIntlClientProvider>
  );
  const view = render(ui());
  return { rerender: () => view.rerender(ui()) };
}

const open = async () => {
  const trigger = screen.getByRole("button", { name: "Open" });
  trigger.focus();
  fireEvent.click(trigger);
  await screen.findByRole("alertdialog");
  return trigger;
};

describe("useConfirm", () => {
  it("resolves true on confirm and returns focus to the trigger", async () => {
    const onResult = vi.fn();
    renderApp(onResult);
    const trigger = await open();
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    await vi.waitFor(() => expect(onResult).toHaveBeenCalledWith(true));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
    expect(trigger).toHaveFocus();
  });

  it("resolves false on cancel", async () => {
    const onResult = vi.fn();
    renderApp(onResult);
    await open();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    await vi.waitFor(() => expect(onResult).toHaveBeenCalledWith(false));
  });

  it("resolves false when the page changes under it", async () => {
    const onResult = vi.fn();
    const { rerender } = renderApp(onResult);
    await open();
    nav.pathname = "/skills";
    rerender();
    await vi.waitFor(() => expect(onResult).toHaveBeenCalledWith(false));
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
  });
});
