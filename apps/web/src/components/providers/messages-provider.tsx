"use client";

import { NextIntlClientProvider, type AbstractIntlMessages } from "next-intl";
import dynamic from "next/dynamic";
import type { ComponentType, ReactNode } from "react";
import { SERVER_TIME_ZONE, type Locale } from "@/i18n/routing";

type ProviderProps = { children: ReactNode };

function providerOf(locale: Locale, messages: AbstractIntlMessages) {
  return function Messages({ children }: ProviderProps) {
    return (
      <NextIntlClientProvider
        locale={locale}
        messages={messages}
        timeZone={SERVER_TIME_ZONE}
      >
        {children}
      </NextIntlClientProvider>
    );
  };
}

// `dynamic`, not `lazy`: it names the texts in the page's head, so they load beside its scripts.
const PROVIDERS: Record<Locale, ComponentType<ProviderProps>> = {
  bg: dynamic(() =>
    import("../../../messages/bg.json").then((file) =>
      providerOf("bg", file.default),
    ),
  ),
  en: dynamic(() =>
    import("../../../messages/en.json").then((file) =>
      providerOf("en", file.default),
    ),
  ),
};

/** Loads the texts as a script the browser caches, instead of sending them with every page. */
export function MessagesProvider({
  locale,
  children,
}: ProviderProps & { locale: Locale }) {
  const Provider = PROVIDERS[locale];

  return <Provider>{children}</Provider>;
}
