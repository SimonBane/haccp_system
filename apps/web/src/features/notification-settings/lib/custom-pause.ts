import {
  addCalendarDays,
  HALF_HOURS,
  isCalendarDate,
  lastPauseDate,
  pauseStartTime,
  wallClockToInstant,
  zonedDateString,
  type WorkingHours,
  isAfter,
} from "@haccp/shared";

/** The organization's clock. */
type Zoned = { now: Temporal.Instant; timeZone: string };

export function customPauseTimes(
  date: string,
  { now, timeZone }: Zoned,
): string[] {
  // A phone's date field can be cleared.
  if (!isCalendarDate(date)) return [];
  // Instants, not strings: the autumn change repeats an hour.
  return HALF_HOURS.filter((time) =>
    isAfter(wallClockToInstant(date, time, timeZone), now),
  );
}

export function customPauseRange(at: Zoned): { min: string; max: string } {
  const today = zonedDateString(at.now, at.timeZone);

  return {
    min: customPauseTimes(today, at).length ? today : addCalendarDays(today, 1),
    max: lastPauseDate(today),
  };
}

export function initialCustomPause(
  workingHours: WorkingHours | null,
  { now, timeZone }: Zoned,
): { date: string; time: string } {
  const date = addCalendarDays(zonedDateString(now, timeZone), 1);
  return { date, time: pauseStartTime(workingHours, date) };
}

/** Keeps the time if the date still offers it, else takes the first one left, if any. */
export function timeForDate(date: string, time: string, at: Zoned): string {
  const times = customPauseTimes(date, at);
  return times.includes(time) ? time : (times[0] ?? time);
}
