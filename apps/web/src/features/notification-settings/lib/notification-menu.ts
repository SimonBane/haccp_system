import {
  zonedDateString,
  zonedTimeString,
  type NotificationSettings,
} from "@haccp/shared";
import { formatDayMonth, relativeDay } from "@/features/today/lib/format";
import { clockLabel } from "./clock-label";

export type NotificationMenuState =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "off" }
  | { kind: "blocked" }
  | { kind: "paused"; until: Date }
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
  now: Date;
}): NotificationMenuState {
  if (settings?.enabled === false) return { kind: "off" };
  if (blocked) return { kind: "blocked" };
  if (!settings) return { kind: isError ? "failed" : "loading" };

  const until = settings.pausedUntil ? new Date(settings.pausedUntil) : null;
  if (until && until > now) return { kind: "paused", until };
  return { kind: "on", hasHours: settings.workingHours !== null };
}

export type MenuFailure = {
  /** The latest failure, kept so one that was dropped isn't taken up again. */
  error: Error | null;
  kind: NotificationMenuState["kind"];
  shown: Error | null;
};

/** A save's failure is told only while the menu stays in the state it happened in. */
export function nextFailure(
  previous: MenuFailure,
  error: Error | null,
  kind: NotificationMenuState["kind"],
): MenuFailure {
  if (error !== previous.error) return { error, kind, shown: error };
  if (kind !== previous.kind) return { error, kind, shown: null };
  return previous;
}

export function pausedUntil(
  until: Date,
  { now, timeZone, locale }: { now: Date; timeZone: string; locale: string },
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
