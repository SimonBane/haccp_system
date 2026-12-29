import { addCalendarDays, zonedDateString } from "@haccp/shared";
import { calendarDateToUtcMilliseconds } from "@/lib/date";

/** `completedAt` is a UTC instant — render it in the site's zone, not the browser's. */
export function formatTimeOfDay(
  timestamp: string,
  locale: string,
  timeZone: string,
): string {
  try {
    return new Intl.DateTimeFormat(locale, {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      timeZone,
    }).format(Temporal.Instant.from(timestamp).epochMilliseconds);
  } catch {
    // oxlint-disable-next-line eslint-js/no-restricted-syntax -- an unknown zone still shows a time
    return new Intl.DateTimeFormat(locale, {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).format(Temporal.Instant.from(timestamp).epochMilliseconds);
  }
}

/** The day of a record in the organization's zone, or null when that is today. */
export function recordedDay(
  recordedAt: string,
  todayDate: string,
  timeZone: string,
): string | null {
  const day = zonedDateString(Temporal.Instant.from(recordedAt), timeZone);
  return day === todayDate ? null : day;
}

export type RelativeDay = "today" | "yesterday" | "tomorrow";

export function relativeDay(
  isoDate: string,
  todayDate: string,
): RelativeDay | null {
  if (isoDate === todayDate) return "today";
  if (isoDate === addCalendarDays(todayDate, -1)) return "yesterday";
  if (isoDate === addCalendarDays(todayDate, 1)) return "tomorrow";
  return null;
}

function dayMonthOptions(locale: string): Intl.DateTimeFormatOptions {
  // Bulgarian Intl prints a short month beside a day as digits ("23.11").
  return {
    day: "numeric",
    month: new Intl.Locale(locale).language === "bg" ? "long" : "short",
  };
}

export function formatDayMonth(isoDate: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    ...dayMonthOptions(locale),
    timeZone: "UTC",
  }).format(calendarDateToUtcMilliseconds(isoDate));
}

export function formatWeekdayDayMonth(isoDate: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    ...dayMonthOptions(locale),
    weekday: "short",
    timeZone: "UTC",
  }).format(calendarDateToUtcMilliseconds(isoDate));
}

export function formatShortDate(isoDate: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    weekday: "short",
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  }).format(calendarDateToUtcMilliseconds(isoDate));
}

export function formatLongDate(isoDate: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(calendarDateToUtcMilliseconds(isoDate));
}
