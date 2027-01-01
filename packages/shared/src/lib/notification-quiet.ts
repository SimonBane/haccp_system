import {
  MIDNIGHT,
  PAUSE_FALLBACK_TIME,
  type NotificationSettings,
  type PauseNotifications,
  type WorkingHours,
} from "../schemas/notification-settings.js";
import { getWeekdayFromDate } from "../schemas/today.js";
import { addCalendarDays, addCalendarMonths } from "./calendar-date.js";
import { isAfter, isBefore } from "./instant.js";
import {
  wallClockToInstant,
  zonedDateString,
  zonedTimeString,
} from "./timezone.js";

export type QuietReason = "turned off" | "paused" | "outside working hours";

function isWorkingTime(
  workingHours: WorkingHours,
  now: Temporal.Instant,
  timeZone: string,
): boolean {
  const range =
    workingHours[getWeekdayFromDate(zonedDateString(now, timeZone))];
  if (!range) return false;

  const time = zonedTimeString(now, timeZone);
  return time >= range.from && (range.to === MIDNIGHT || time <= range.to);
}

export function quietReason(
  settings: NotificationSettings,
  { now, timeZone }: { now: Temporal.Instant; timeZone: string },
): QuietReason | null {
  if (!settings.enabled) return "turned off";
  if (
    settings.pausedUntil &&
    isBefore(now, Temporal.Instant.from(settings.pausedUntil))
  ) {
    return "paused";
  }
  if (
    settings.workingHours &&
    !isWorkingTime(settings.workingHours, now, timeZone)
  ) {
    return "outside working hours";
  }
  return null;
}

/** The day's first working minute, or 06:00. */
export function pauseStartTime(
  workingHours: WorkingHours | null,
  date: string,
): string {
  return workingHours?.[getWeekdayFromDate(date)]?.from ?? PAUSE_FALLBACK_TIME;
}

export function lastPauseDate(today: string): string {
  return addCalendarMonths(today, 12);
}

/** Null for a moment that is past or more than a year ahead. */
export function pauseEnd(
  pause: PauseNotifications,
  {
    workingHours,
    now,
    timeZone,
  }: {
    workingHours: WorkingHours | null;
    now: Temporal.Instant;
    timeZone: string;
  },
): Temporal.Instant | null {
  if (pause.until === "hour") return now.add({ hours: 1 });

  const today = zonedDateString(now, timeZone);
  if (pause.until === "tomorrow") {
    const tomorrow = addCalendarDays(today, 1);
    return wallClockToInstant(
      tomorrow,
      pauseStartTime(workingHours, tomorrow),
      timeZone,
    );
  }

  const moment = wallClockToInstant(pause.date, pause.time, timeZone);
  const isPast = !isAfter(moment, now);
  const isTooFar = pause.date > lastPauseDate(today);
  return isPast || isTooFar ? null : moment;
}
