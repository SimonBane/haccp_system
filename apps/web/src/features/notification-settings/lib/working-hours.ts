import {
  CHECK_SCHEDULE_ALL_WEEKDAYS,
  MIDNIGHT,
  type CheckScheduleWeekday,
  type WorkingHours,
  type WorkingRange,
} from "@haccp/shared";

export type HoursMode = "any" | "every" | "weekdays" | "custom";

const WEEKDAYS = CHECK_SCHEDULE_ALL_WEEKDAYS.slice(0, 5);
const DEFAULT_RANGE: WorkingRange = { from: "08:00", to: "18:00" };

export const START_TIMES = Array.from({ length: 48 }, (_, step) => {
  const hour = String(Math.floor(step / 2)).padStart(2, "0");
  return `${hour}:${step % 2 ? "30" : "00"}`;
});

export function endTimes(from: string): string[] {
  return [...START_TIMES.filter((time) => time > from), MIDNIGHT];
}

function sameRange(a: WorkingRange | null, b: WorkingRange | null): boolean {
  return a?.from === b?.from && a?.to === b?.to;
}

export function sameHours(
  a: WorkingHours | null,
  b: WorkingHours | null,
): boolean {
  if (!a || !b) return a === b;
  return CHECK_SCHEDULE_ALL_WEEKDAYS.every((day) => sameRange(a[day], b[day]));
}

function weekOf(
  range: WorkingRange,
  days: CheckScheduleWeekday[],
): WorkingHours {
  return Object.fromEntries(
    CHECK_SCHEDULE_ALL_WEEKDAYS.map((day) => [
      day,
      days.includes(day) ? range : null,
    ]),
  ) as WorkingHours;
}

export function hoursMode(hours: WorkingHours | null): HoursMode {
  if (!hours) return "any";

  const { monday } = hours;
  if (!monday) return "custom";
  if (sameHours(hours, weekOf(monday, CHECK_SCHEDULE_ALL_WEEKDAYS))) {
    return "every";
  }
  return sameHours(hours, weekOf(monday, WEEKDAYS)) ? "weekdays" : "custom";
}

/** Whether the dropdown stays on Custom, and what a failed save brings back. */
export type CustomChoice = {
  kept: boolean;
  earlier: boolean;
  /** The hours last seen on screen. */
  hours: WorkingHours | null;
};

export type CustomChoiceEvent =
  | { type: "hours"; hours: WorkingHours | null }
  /** `sends`: there is something to save. `saving`: an earlier save is under way. */
  | { type: "change"; custom: boolean; sends: boolean; saving: boolean }
  | { type: "failed" };

export function startChoice(hours: WorkingHours | null): CustomChoice {
  const kept = hoursMode(hours) === "custom";
  return { kept, earlier: kept, hours };
}

export function nextChoice(
  choice: CustomChoice,
  event: CustomChoiceEvent,
): CustomChoice {
  switch (event.type) {
    case "hours": {
      const { hours } = event;
      // Once shown, Custom stays for as long as there are hours to show.
      const kept =
        hours !== null && (choice.kept || hoursMode(hours) === "custom");
      return { ...choice, hours, kept };
    }
    case "change": {
      const { custom, sends, saving } = event;
      // Under several saves, a failure goes back to before the first of them.
      const earlier = !sends ? custom : saving ? choice.earlier : choice.kept;
      return { ...choice, kept: custom, earlier };
    }
    case "failed":
      return { ...choice, kept: choice.earlier };
  }
}

export function shownMode(
  hours: WorkingHours | null,
  { kept }: CustomChoice,
): HoursMode {
  return kept && hours ? "custom" : hoursMode(hours);
}

export function changeMode(
  hours: WorkingHours | null,
  mode: HoursMode,
): WorkingHours | null {
  if (mode === "any") return null;

  const first =
    CHECK_SCHEDULE_ALL_WEEKDAYS.map((day) => hours?.[day]).find(Boolean) ??
    DEFAULT_RANGE;

  if (mode === "weekdays") return weekOf(first, WEEKDAYS);
  if (mode === "custom" && hours) return hours;
  return weekOf(first, CHECK_SCHEDULE_ALL_WEEKDAYS);
}

function withRange(
  hours: WorkingHours,
  mode: HoursMode,
  day: CheckScheduleWeekday,
  range: WorkingRange | null,
): WorkingHours {
  const days =
    mode === "every"
      ? CHECK_SCHEDULE_ALL_WEEKDAYS
      : mode === "weekdays"
        ? WEEKDAYS
        : [day];

  return { ...hours, ...Object.fromEntries(days.map((each) => [each, range])) };
}

/** In "every" and "weekdays" the change goes to all of the mode's days. */
export function changeFrom(
  hours: WorkingHours,
  mode: HoursMode,
  day: CheckScheduleWeekday,
  from: string | null,
): WorkingHours {
  if (from === null) return withRange(hours, mode, day, null);

  const kept = hours[day]?.to ?? DEFAULT_RANGE.to;
  // A kept end of Midnight is "00:00", never later, so it lands on Midnight too.
  return withRange(hours, mode, day, {
    from,
    to: kept > from ? kept : MIDNIGHT,
  });
}

export function changeTo(
  hours: WorkingHours,
  mode: HoursMode,
  day: CheckScheduleWeekday,
  to: string,
): WorkingHours {
  const from = hours[day]?.from;
  return from ? withRange(hours, mode, day, { from, to }) : hours;
}

export function canBeNone(
  hours: WorkingHours,
  day: CheckScheduleWeekday,
): boolean {
  return CHECK_SCHEDULE_ALL_WEEKDAYS.some(
    (other) => other !== day && hours[other] !== null,
  );
}
