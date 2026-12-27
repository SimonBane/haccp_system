import { bgBG } from "@clerk/localizations";
import { getLocalizedPath } from "@haccp/shared";
import type { Locale } from "@/i18n/routing";

const clerkLocalizations = {
  bg: bgBG,
  // Built into Clerk.
  en: undefined,
} as const;

export function getClerkLocalization(locale: Locale): typeof bgBG | undefined {
  return clerkLocalizations[locale];
}

export function getClerkLocalePath(locale: Locale, path: string): string {
  return getLocalizedPath(locale, path);
}
