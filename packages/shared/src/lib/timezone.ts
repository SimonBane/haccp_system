import { calendarDay } from "./calendar-date.js";
import { isAfter } from "./instant.js";

/** The single shared IANA timezone validator — reused by schemas and, later, the materializer. */
export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

export function zonedDateString(
  instant: Temporal.Instant,
  timeZone: string,
): string {
  return instant.toZonedDateTimeISO(timeZone).toPlainDate().toString();
}

export function zonedTimeString(
  instant: Temporal.Instant,
  timeZone: string,
): string {
  return instant
    .toZonedDateTimeISO(timeZone)
    .toPlainTime()
    .toString({ smallestUnit: "minute" });
}

export function zonedMinutesOfDay(
  instant: Temporal.Instant,
  timeZone: string,
): number {
  const { hour, minute } = instant.toZonedDateTimeISO(timeZone);
  return hour * 60 + minute;
}

/** A skipped time moves to after the jump; a repeated one is its second occurrence. */
export function wallClockToInstant(
  date: string,
  time: string,
  timeZone: string,
): Temporal.Instant {
  return calendarDay(date)
    .toPlainDateTime(time)
    .toZonedDateTime(timeZone, { disambiguation: "later" })
    .toInstant();
}

export function startOfLocalDay(
  date: string,
  timeZone: string,
): Temporal.Instant {
  return wallClockToInstant(date, "00:00", timeZone);
}

/** Leeway for a device clock running slightly ahead of the server. */
export const ENTRY_FUTURE_TOLERANCE_MINUTES = 5;

export function isEntryInFuture(
  date: string,
  time: string,
  now: Temporal.Instant,
  timeZone: string,
): boolean {
  return isAfter(
    wallClockToInstant(date, time, timeZone),
    now.add({ minutes: ENTRY_FUTURE_TOLERANCE_MINUTES }),
  );
}
