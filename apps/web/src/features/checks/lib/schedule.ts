import {
  CHECK_SCHEDULE_ALL_WEEKDAYS,
  CHECK_SCHEDULE_WEEKDAYS,
  parseScheduledTimeToMinutes,
  sortScheduledTimes,
  type CheckScheduleWeekday,
} from "@haccp/shared";
import { isStartOfDay } from "./completion-window";

const MINUTES_PER_DAY = 1440;

const REPEAT_INTERVALS = [30, 60, 120, 180, 240, 360] as const;

export type DayPreset = "every" | "weekdays" | "weekends";

const WEEKEND_DAYS: CheckScheduleWeekday[] = ["saturday", "sunday"];

const PRESET_DAYS: Record<DayPreset, readonly CheckScheduleWeekday[]> = {
  every: CHECK_SCHEDULE_ALL_WEEKDAYS,
  weekdays: CHECK_SCHEDULE_WEEKDAYS,
  weekends: WEEKEND_DAYS,
};

export function minutesToTime(minutes: number): string {
  const wrapped =
    ((minutes % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  const hours = String(Math.floor(wrapped / 60)).padStart(2, "0");
  return `${hours}:${String(wrapped % 60).padStart(2, "0")}`;
}

export function daysForPreset(preset: DayPreset): CheckScheduleWeekday[] {
  return [...PRESET_DAYS[preset]];
}

export function matchDayPreset(
  days: readonly CheckScheduleWeekday[],
): DayPreset | null {
  const set = new Set(days);
  for (const preset of ["every", "weekdays", "weekends"] as const) {
    const expected = PRESET_DAYS[preset];
    if (set.size === expected.length && expected.every((day) => set.has(day))) {
      return preset;
    }
  }
  return null;
}

/** The builder's days choice; weekends and any other set are custom. */
export type DaysMode = "every" | "weekdays" | "custom";

/** Custom days that make up every day or Monday to Friday read back as that choice. */
export function daysModeOf(days: readonly CheckScheduleWeekday[]): DaysMode {
  const preset = matchDayPreset(days);
  return preset === "every" || preset === "weekdays" ? preset : "custom";
}

/** Custom starts empty rather than carrying over the preset picked before it. */
export function daysForMode(mode: DaysMode): CheckScheduleWeekday[] {
  return mode === "custom" ? [] : daysForPreset(mode);
}

/** The gap when 3+ times are evenly spaced by a familiar interval, so a summary can say "every 2 h". */
export function detectRepeatInterval(times: readonly string[]): number | null {
  if (times.length < 3) return null;
  const minutes = sortScheduledTimes([...times]).map(
    parseScheduledTimeToMinutes,
  );
  const gap = minutes[1] - minutes[0];
  for (let index = 2; index < minutes.length; index += 1) {
    if (minutes[index] - minutes[index - 1] !== gap) return null;
  }
  return (REPEAT_INTERVALS as readonly number[]).includes(gap) ? gap : null;
}

export function smallestGap(times: readonly string[]): number | null {
  if (times.length < 2) return null;
  const minutes = sortScheduledTimes([...times]).map(
    parseScheduledTimeToMinutes,
  );
  let gap = Infinity;
  for (let index = 1; index < minutes.length; index += 1) {
    gap = Math.min(gap, minutes[index] - minutes[index - 1]);
  }
  return gap;
}

/** True when the next check opens before the previous one is overdue; a window with no deadline never overlaps by design. */
export function windowsOverlap(
  times: readonly string[],
  opensBefore: number,
  dueAfter: number | null,
): boolean {
  if (dueAfter === null) return false;
  const gap = smallestGap(times);
  return gap !== null && gap < opensBefore + dueAfter;
}

export function opensAt(time: string, opensBefore: number): string {
  return minutesToTime(
    Math.max(0, parseScheduledTimeToMinutes(time) - opensBefore),
  );
}

export function overdueAt(time: string, dueAfter: number): string {
  return minutesToTime(
    Math.min(MINUTES_PER_DAY - 1, parseScheduledTimeToMinutes(time) + dueAfter),
  );
}

export type TimelineMark = { time: string; left: number };
export type TimelineBar = { left: number; width: number };

/** Positions in percent of a 24 h strip; with no window there are no bars and every check is open all day. */
export function buildTimeline(
  times: readonly string[],
  window: { opensBefore: number; dueAfter: number | null } | null,
): { marks: TimelineMark[]; bars: TimelineBar[] } {
  const marks = times.map((time) => ({
    time,
    left: (parseScheduledTimeToMinutes(time) / MINUTES_PER_DAY) * 100,
  }));
  if (!window) return { marks, bars: [] };

  const bars = times.flatMap((time) => {
    const minute = parseScheduledTimeToMinutes(time);
    // Open since midnight is the default, so only the time after the check earns a bar.
    const start = isStartOfDay(window.opensBefore)
      ? minute
      : Math.max(0, minute - window.opensBefore);
    const end =
      window.dueAfter === null
        ? MINUTES_PER_DAY
        : Math.min(MINUTES_PER_DAY, minute + window.dueAfter);
    if (end <= start) return [];
    return [
      {
        left: (start / MINUTES_PER_DAY) * 100,
        width: Math.max(0.5, ((end - start) / MINUTES_PER_DAY) * 100),
      },
    ];
  });
  return { marks, bars };
}
