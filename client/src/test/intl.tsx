import type { ReactNode } from "react";
import { NextIntlClientProvider } from "next-intl";
import { LOCALE, loadMessages } from "@/i18n/request";

const messages = loadMessages(LOCALE);

export function IntlProvider({ children }: { children: ReactNode }) {
  return (
    <NextIntlClientProvider locale={LOCALE} messages={messages}>
      {children}
    </NextIntlClientProvider>
  );
}
