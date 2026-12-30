import { getLocalizedPath } from "@haccp/shared";
import { leaveApp } from "@/lib/auth/leave-app";
import { localeCookieMaxAge, type Locale } from "./routing";

const LOCALE_COOKIE_NAME = "NEXT_LOCALE";

/** With a full page load: the other language is a second copy of the app, kept with its old state. */
export function switchLocale(locale: Locale, path: string): void {
  document.cookie = `${LOCALE_COOKIE_NAME}=${locale}; path=/; max-age=${localeCookieMaxAge}; SameSite=Lax`;
  leaveApp(getLocalizedPath(locale, path));
}
