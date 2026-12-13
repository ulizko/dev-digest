/* confirm.tsx — app-wide confirmation for irreversible actions:
   `if (await confirm({ title, body, confirmLabel })) …` in place of window.confirm. */
"use client";

import React from "react";
import { usePathname } from "next/navigation";
import { useTranslations } from "next-intl";
import { ConfirmDialog } from "@devdigest/ui";

export interface ConfirmOptions {
  title: string;
  body?: string;
  confirmLabel: string;
}

type Confirm = (options: ConfirmOptions) => Promise<boolean>;

const ConfirmCtx = React.createContext<Confirm | null>(null);

export function useConfirm(): Confirm {
  const confirm = React.useContext(ConfirmCtx);
  if (!confirm) throw new Error("useConfirm must be used within <ConfirmProvider>");
  return confirm;
}

export function ConfirmProvider({ children }: { children: React.ReactNode }) {
  const t = useTranslations("common");
  const pathname = usePathname();
  const [options, setOptions] = React.useState<ConfirmOptions | null>(null);
  const resolver = React.useRef<((ok: boolean) => void) | null>(null);
  const returnFocus = React.useRef<HTMLElement | null>(null);

  const confirm = React.useCallback<Confirm>(
    (next) =>
      new Promise((resolve) => {
        if (resolver.current) resolver.current(false);
        else returnFocus.current = document.activeElement as HTMLElement | null;
        resolver.current = resolve;
        setOptions(next);
      }),
    [],
  );

  const settle = React.useCallback((ok: boolean) => {
    if (!resolver.current) return;
    resolver.current(ok);
    resolver.current = null;
    setOptions(null);
    if (returnFocus.current?.isConnected) returnFocus.current.focus();
    returnFocus.current = null;
  }, []);
  const cancel = React.useCallback(() => settle(false), [settle]);

  React.useEffect(() => cancel, [pathname, cancel]);

  return (
    <ConfirmCtx.Provider value={confirm}>
      {children}
      {options && (
        <ConfirmDialog
          title={options.title}
          body={options.body}
          confirmLabel={options.confirmLabel}
          cancelLabel={t("actions.cancel")}
          onConfirm={() => settle(true)}
          onCancel={cancel}
        />
      )}
    </ConfirmCtx.Provider>
  );
}
