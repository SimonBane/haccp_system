import {
  getLocalizedPath,
  NOTIFICATION_PARAM,
  type AppLocale,
  type PushPayload,
} from "@haccp/shared";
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

/** Not Safari's declarative format: a tap on one of those reloads the open app. */
export function buildPushPayload({
  notificationId,
  title,
  body,
  locationName,
  locale,
}: {
  notificationId: string;
  title: string;
  body: string;
  locationName: string | null;
  locale: AppLocale;
}): string {
  const appUrl = env.WEB_APP_URL.replace(/\/$/, "");
  const path = getLocalizedPath(locale, "/dashboard");

  // First, so that shortening a long body never cuts it off.
  const text = locationName ? `${locationName} · ${body}` : body;

  return JSON.stringify({
    title: shorten(title, TITLE_LIMIT),
    body: shorten(text, BODY_LIMIT),
    url: `${appUrl}${path}?${NOTIFICATION_PARAM}=${notificationId}`,
    tag: notificationId,
    lang: locale,
  } satisfies PushPayload);
}
