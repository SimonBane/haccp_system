import { getLocalizedPath, type AppLocale } from "@haccp/shared";
import { env } from "../../env.js";

const TITLE_LIMIT = 120;
const BODY_LIMIT = 500;

// Counted in code points, so a surrogate pair is never split.
function shorten(text: string, limit: number): string {
  const characters = Array.from(text);
  return characters.length <= limit
    ? text
    : `${characters.slice(0, limit - 1).join("")}…`;
}

/** WebKit's declarative web push format, which our service worker reads too. */
export function buildPushPayload({
  notificationId,
  title,
  body,
  locale,
}: {
  notificationId: string;
  title: string;
  body: string;
  locale: AppLocale;
}): string {
  const appUrl = env.WEB_APP_URL.replace(/\/$/, "");
  const path = getLocalizedPath(locale, "/dashboard");

  return JSON.stringify({
    web_push: 8030,
    // Without it the browser shows the push itself and never wakes our service worker.
    mutable: true,
    notification: {
      title: shorten(title, TITLE_LIMIT),
      body: shorten(body, BODY_LIMIT),
      navigate: `${appUrl}${path}?notification=${notificationId}`,
      tag: notificationId,
      lang: locale,
    },
  });
}
