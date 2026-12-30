import { defineRouting } from "next-intl/routing";

export const localeCookieMaxAge = 60 * 60 * 24 * 365;

export const routing = defineRouting({
  locales: ["bg", "en"],
  defaultLocale: "bg",
  localePrefix: "as-needed",
  localeDetection: true,
  localeCookie: {
    maxAge: localeCookieMaxAge,
  },
});

export type Locale = (typeof routing.locales)[number];

/** The inverse of `getLocalizedPath`. */
export function splitLocalizedPath(pathname: string): {
  locale: Locale;
  path: string;
} {
  const [, first = "", ...rest] = pathname.split("/");
  const locale = routing.locales.find((known) => known === first);

  return locale && locale !== routing.defaultLocale
    ? { locale, path: `/${rest.join("/")}` }
    : { locale: routing.defaultLocale, path: pathname };
}

/** The same on both sides, so text can't differ. Dates name the company's zone themselves. */
export const SERVER_TIME_ZONE = "UTC";
