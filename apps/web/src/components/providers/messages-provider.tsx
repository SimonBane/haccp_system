"use client";

import { NextIntlClientProvider, type AbstractIntlMessages } from "next-intl";
import { use, type ReactNode } from "react";
import { SERVER_TIME_ZONE, type Locale } from "@/i18n/routing";

type MessagesModule = { default: AbstractIntlMessages };

const LOADERS: Record<Locale, () => Promise<MessagesModule>> = {
  bg: () => import("../../../messages/bg.json"),
  en: () => import("../../../messages/en.json"),
};

const loaded = new Map<Locale, Promise<MessagesModule>>();

function loadMessages(locale: Locale): Promise<MessagesModule> {
  const existing = loaded.get(locale);
  if (existing) return existing;

  const loading = LOADERS[locale]();
  loaded.set(locale, loading);
  return loading;
}

/** Loads the texts as a script the browser caches, instead of sending them with every page. */
export function MessagesProvider({
  locale,
  children,
}: {
  locale: Locale;
  children: ReactNode;
}) {
  const messages = use(loadMessages(locale)).default;

  return (
    <NextIntlClientProvider
      locale={locale}
      messages={messages}
      timeZone={SERVER_TIME_ZONE}
    >
      {children}
    </NextIntlClientProvider>
  );
}
