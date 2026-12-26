import {
  CHECK_SCHEDULE_ALL_WEEKDAYS,
  MIDNIGHT,
  type CheckScheduleWeekday,
  type WorkingHours,
  type WorkingRange,
} from "@haccp/shared";
import { describe, expect, it } from "vitest";
import { clockLabel } from "./clock-label.js";
import {
  canBeNone,
  changeFrom,
  changeMode,
  changeTo,
  endTimes,
  hoursMode,
  nextChoice,
  sameHours,
  shownMode,
  startChoice,
  START_TIMES,
  type CustomChoice,
  type CustomChoiceEvent,
} from "./working-hours.js";

const range = (from: string, to: string): WorkingRange => ({ from, to });
const DAY = range("08:00", "18:00");

const week = (
  value: WorkingRange | null,
  days: Partial<WorkingHours> = {},
): WorkingHours => ({
  monday: value,
  tuesday: value,
  wednesday: value,
  thursday: value,
  friday: value,
  saturday: value,
  sunday: value,
  ...days,
});

const weekdays = (value: WorkingRange): WorkingHours =>
  week(value, { saturday: null, sunday: null });

describe("hoursMode", () => {
  it("is any time without hours", () => {
    expect(hoursMode(null)).toBe("any");
  });

  it("is every day for seven equal days", () => {
    expect(hoursMode(week(DAY))).toBe("every");
  });

  it("is weekdays for an equal Monday to Friday and a free weekend", () => {
    expect(hoursMode(weekdays(DAY))).toBe("weekdays");
  });

  it.each<[string, WorkingHours]>([
    ["a day ends differently", week(DAY, { friday: range("08:00", "17:00") })],
    [
      "a day starts differently",
      week(DAY, { sunday: range("09:00", "18:00") }),
    ],
    ["one weekend day is free", week(DAY, { sunday: null })],
    ["a weekday is free", { ...weekdays(DAY), monday: null }],
    ["only the weekend has hours", week(null, { saturday: DAY, sunday: DAY })],
  ])("is custom when %s", (_name, hours) => {
    expect(hoursMode(hours)).toBe("custom");
  });
});

describe("changeMode", () => {
  it.each<["every" | "weekdays" | "custom", WorkingHours]>([
    ["every", week(DAY)],
    ["weekdays", weekdays(DAY)],
    ["custom", week(DAY)],
  ])("starts %s from any time at 8:00 to 18:00", (mode, expected) => {
    expect(changeMode(null, mode)).toEqual(expected);
  });

  it("starts custom from what applied to each day", () => {
    const hours = weekdays(range("09:00", "17:00"));

    expect(changeMode(hours, "custom")).toEqual(hours);
  });

  it("takes the first day with hours for every day", () => {
    const late = range("12:00", "22:00");
    const hours = week(DAY, { monday: null, tuesday: late });

    expect(changeMode(hours, "every")).toEqual(week(late));
  });

  it("takes the first day with hours for weekdays", () => {
    const late = range("12:00", "22:00");
    const hours = week(null, { saturday: late });

    expect(changeMode(hours, "weekdays")).toEqual(weekdays(late));
  });

  it("removes the hours for any time", () => {
    expect(changeMode(week(DAY), "any")).toBeNull();
    expect(changeMode(null, "any")).toBeNull();
  });
});

describe("changeFrom", () => {
  const monday = (
    before: WorkingRange | null,
    from: string | null,
  ): WorkingRange | null =>
    changeFrom(week(DAY, { monday: before }), "custom", "monday", from).monday;

  it("keeps an end that is still later", () => {
    expect(monday(DAY, "17:30")).toEqual(range("17:30", "18:00"));
  });

  it.each(["19:00", "18:00"])(
    "ends at Midnight when the end is no longer later than %s",
    (from) => {
      expect(monday(DAY, from)).toEqual(range(from, MIDNIGHT));
    },
  );

  it("keeps Midnight as the end", () => {
    expect(monday(range("22:00", MIDNIGHT), "00:00")).toEqual(
      range("00:00", MIDNIGHT),
    );
  });

  it.each([
    ["08:00", range("08:00", "18:00")],
    ["18:00", range("18:00", MIDNIGHT)],
  ])("gives a free day an end when it starts at %s", (from, expected) => {
    expect(monday(null, from)).toEqual(expected);
  });

  it("frees only the chosen day in custom", () => {
    expect(changeFrom(week(DAY), "custom", "monday", null)).toEqual(
      week(DAY, { monday: null }),
    );
  });

  it("changes Monday to Friday together in weekdays", () => {
    expect(changeFrom(weekdays(DAY), "weekdays", "monday", "09:00")).toEqual(
      weekdays(range("09:00", "18:00")),
    );
  });

  it("changes all seven days together in every day", () => {
    expect(changeFrom(week(DAY), "every", "monday", "09:00")).toEqual(
      week(range("09:00", "18:00")),
    );
  });
});

describe("changeTo", () => {
  it.each<["every" | "weekdays" | "custom", WorkingHours, WorkingHours]>([
    ["every", week(DAY), week(range("08:00", "20:00"))],
    ["weekdays", weekdays(DAY), weekdays(range("08:00", "20:00"))],
    ["custom", week(DAY), week(DAY, { monday: range("08:00", "20:00") })],
  ])("changes the days of %s", (mode, before, expected) => {
    expect(changeTo(before, mode, "monday", "20:00")).toEqual(expected);
  });
});

describe("canBeNone", () => {
  it("is false only for the last day with hours", () => {
    const hours = week(null, { friday: DAY });
    const allowed = CHECK_SCHEDULE_ALL_WEEKDAYS.filter(
      (day: CheckScheduleWeekday) => canBeNone(hours, day),
    );

    expect(allowed).not.toContain("friday");
    expect(allowed).toHaveLength(6);
  });

  it("is true while another day has hours", () => {
    expect(canBeNone(week(DAY), "monday")).toBe(true);
  });
});

describe("sameHours", () => {
  it("compares the days, not the objects", () => {
    expect(sameHours(week(DAY), week({ ...DAY }))).toBe(true);
    expect(sameHours(null, null)).toBe(true);
    expect(sameHours(week(DAY), null)).toBe(false);
    expect(sameHours(week(DAY), week(DAY, { sunday: null }))).toBe(false);
  });
});

describe("the Custom choice", () => {
  const equalDays = week(DAY);
  const unequalDays = week(DAY, { friday: range("12:00", "22:00") });
  const freeWeekend = weekdays(DAY);

  const after = (
    saved: WorkingHours | null,
    ...events: CustomChoiceEvent[]
  ): CustomChoice => events.reduce(nextChoice, startChoice(saved));
  const arrived = (hours: WorkingHours | null): CustomChoiceEvent => ({
    type: "hours",
    hours,
  });
  const picked = (
    custom: boolean,
    { sends = true, saving = false } = {},
  ): CustomChoiceEvent => ({ type: "change", custom, sends, saving });
  const failed: CustomChoiceEvent = { type: "failed" };

  it("starts from the saved hours", () => {
    expect(shownMode(unequalDays, startChoice(unequalDays))).toBe("custom");
    expect(shownMode(equalDays, startChoice(equalDays))).toBe("every");
    expect(shownMode(null, startChoice(null))).toBe("any");
  });

  it("stays while the days become equal", () => {
    const choice = after(unequalDays, arrived(equalDays));

    expect(shownMode(equalDays, choice)).toBe("custom");
  });

  it("is kept once hours from elsewhere show it", () => {
    const choice = after(equalDays, arrived(unequalDays), arrived(equalDays));

    expect(shownMode(equalDays, choice)).toBe("custom");
  });

  it("is dropped with the hours", () => {
    const choice = after(unequalDays, arrived(null), arrived(equalDays));

    expect(shownMode(equalDays, choice)).toBe("every");
  });

  it("gives way to another choice", () => {
    const choice = after(unequalDays, picked(false), arrived(freeWeekend));

    expect(shownMode(freeWeekend, choice)).toBe("weekdays");
  });

  it("comes back when the choice that replaced it fails to save", () => {
    const choice = after(
      unequalDays,
      arrived(equalDays),
      picked(false),
      arrived(freeWeekend),
      failed,
      arrived(equalDays),
    );

    expect(shownMode(equalDays, choice)).toBe("custom");
  });

  it("goes back to the choice before several failed saves", () => {
    const choice = after(
      unequalDays,
      picked(false),
      arrived(freeWeekend),
      picked(false, { saving: true }),
      arrived(null),
      failed,
      arrived(unequalDays),
      arrived(equalDays),
    );

    expect(shownMode(equalDays, choice)).toBe("custom");
  });

  it("does not appear when picking it fails to save", () => {
    const choice = after(
      null,
      picked(true),
      arrived(equalDays),
      failed,
      arrived(null),
    );

    expect(shownMode(null, choice)).toBe("any");
  });

  it("outlives a failed save when picked after it without one", () => {
    const choice = after(
      equalDays,
      picked(false),
      arrived(freeWeekend),
      picked(true, { sends: false, saving: true }),
      failed,
      arrived(equalDays),
    );

    expect(shownMode(equalDays, choice)).toBe("custom");
  });
});

describe("times", () => {
  it("starts on every half hour", () => {
    expect(START_TIMES).toHaveLength(48);
    expect(START_TIMES.at(0)).toBe("00:00");
    expect(START_TIMES.at(1)).toBe("00:30");
    expect(START_TIMES.at(-1)).toBe("23:30");
  });

  it("ends from half an hour later up to Midnight", () => {
    const times = endTimes("08:00");

    expect(times).toHaveLength(32);
    expect(times.at(0)).toBe("08:30");
    expect(times.at(-1)).toBe(MIDNIGHT);
  });

  it("offers only Midnight after the last start", () => {
    expect(endTimes("23:30")).toEqual([MIDNIGHT]);
  });

  it.each([
    ["08:00", "8:00"],
    ["00:30", "0:30"],
    ["18:00", "18:00"],
  ])("shows %s as %s", (time, label) => {
    expect(clockLabel(time)).toBe(label);
  });
});
