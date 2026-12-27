import {
  zonedDateString,
  zonedTimeString,
  type NotificationSettings,
  isAfter,
} from "@haccp/shared";
import { formatDayMonth, relativeDay } from "@/features/today/lib/format";
import { clockLabel } from "./clock-label";

export type NotificationMenuState =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "off" }
  | { kind: "blocked" }
  | { kind: "paused"; until: Temporal.Instant }
  | { kind: "on"; hasHours: boolean };

export function notificationMenuState({
  settings,
  isError,
  blocked,
  now,
}: {
  settings: NotificationSettings | undefined;
  isError: boolean;
  /** Notifications were refused on this device. */
  blocked: boolean;
  now: Temporal.Instant;
}): NotificationMenuState {
  if (settings?.enabled === false) return { kind: "off" };
  if (blocked) return { kind: "blocked" };
  if (!settings) return { kind: isError ? "failed" : "loading" };

  const until = settings.pausedUntil
    ? Temporal.Instant.from(settings.pausedUntil)
    : null;
  if (until && isAfter(until, now)) return { kind: "paused", until };
  return { kind: "on", hasHours: settings.workingHours !== null };
}

/** What the menu's row says; null while nothing true can be said in a word. */
export function menuStatus(
  { kind }: NotificationMenuState,
  { deviceSetUp }: { deviceSetUp: boolean },
): "on" | "paused" | "off" | "blocked" | null {
  switch (kind) {
    case "loading":
    case "failed":
      return null;
    case "on":
      return deviceSetUp ? "on" : null;
    default:
      return kind;
  }
}

export function pausedUntil(
  until: Temporal.Instant,
  {
    now,
    timeZone,
    locale,
  }: { now: Temporal.Instant; timeZone: string; locale: string },
):
  | { day: "today"; time: string }
  | { day: "tomorrow"; time: string }
  | { day: "later"; time: string; date: string } {
  const date = zonedDateString(until, timeZone);
  const time = clockLabel(zonedTimeString(until, timeZone));
  const day = relativeDay(date, zonedDateString(now, timeZone));

  if (day === "today" || day === "tomorrow") return { day, time };
  return { day: "later", time, date: formatDayMonth(date, locale) };
}
