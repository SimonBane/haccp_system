import {
  addCalendarDays,
  addCalendarMonths,
  isCalendarDate,
  pauseStartTime,
  wallClockToInstant,
  zonedDateString,
  type WorkingHours,
} from "@haccp/shared";
import { START_TIMES } from "./working-hours";

/** The organization's clock. */
type Zoned = { now: Date; timeZone: string };

export function customPauseTimes(
  date: string,
  { now, timeZone }: Zoned,
): string[] {
  // A phone's date field can be cleared.
  if (!isCalendarDate(date)) return [];
  // Instants, not strings: the autumn change repeats an hour.
  return START_TIMES.filter(
    (time) => wallClockToInstant(date, time, timeZone) > now,
  );
}

export function customPauseRange(at: Zoned): { min: string; max: string } {
  const today = zonedDateString(at.now, at.timeZone);

  return {
    min: customPauseTimes(today, at).length ? today : addCalendarDays(today, 1),
    // The API's limit.
    max: addCalendarMonths(today, 12),
  };
}

export function initialCustomPause(
  workingHours: WorkingHours | null,
  { now, timeZone }: Zoned,
): { date: string; time: string } {
  const date = addCalendarDays(zonedDateString(now, timeZone), 1);
  return { date, time: pauseStartTime(workingHours, date) };
}

/** Keeps the time if the date still offers it, else the first one left. */
export function timeForDate(
  date: string,
  time: string,
  at: Zoned,
): string | null {
  const times = customPauseTimes(date, at);
  return times.includes(time) ? time : (times[0] ?? null);
}
