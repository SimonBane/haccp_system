import { describe, expect, it } from "vitest";
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  type NotificationSettings,
  type PauseNotifications,
  type WorkingHours,
} from "../schemas/notification-settings.js";
import { instantToIso } from "./instant.js";
import { pauseEnd, pauseStartTime, quietReason } from "./notification-quiet.js";

const SOFIA = "Europe/Sofia";

const noHours: WorkingHours = {
  monday: null,
  tuesday: null,
  wednesday: null,
  thursday: null,
  friday: null,
  saturday: null,
  sunday: null,
};

const day = { from: "08:00", to: "18:00" };

const week: WorkingHours = {
  ...noHours,
  monday: day,
  tuesday: day,
  wednesday: day,
  thursday: day,
  friday: day,
};

const reason = (
  instant: string,
  settings: Partial<NotificationSettings>,
  timeZone = SOFIA,
) =>
  quietReason(
    { ...DEFAULT_NOTIFICATION_SETTINGS, ...settings },
    { now: Temporal.Instant.from(instant), timeZone },
  );

describe("quietReason", () => {
  it.each([
    ["2026-12-25T05:59:59Z", "outside working hours"], // 07:59
    ["2026-12-25T06:00:00Z", null], // 08:00
    ["2026-12-25T16:00:59Z", null], // 18:00, the last minute counts
    ["2026-12-25T16:01:00Z", "outside working hours"],
    ["2026-12-26T10:00:00Z", "outside working hours"], // Saturday
  ])("at %s with weekday hours: %s", (instant, expected) => {
    expect(reason(instant, { workingHours: week })).toBe(expected);
  });

  it("counts an end of Midnight as the end of that day", () => {
    const workingHours = {
      ...noHours,
      friday: { from: "22:00", to: "00:00" },
    };

    expect(reason("2026-12-25T21:59:59Z", { workingHours })).toBeNull();
    expect(reason("2026-12-25T22:00:00Z", { workingHours })).toBe(
      "outside working hours",
    );
  });

  it("covers the whole day from 00:00 to Midnight", () => {
    const workingHours = {
      ...noHours,
      friday: { from: "00:00", to: "00:00" },
    };

    expect(reason("2026-12-24T22:00:00Z", { workingHours })).toBeNull();
    expect(reason("2026-12-25T10:00:00Z", { workingHours })).toBeNull();
    expect(reason("2026-12-25T21:59:59Z", { workingHours })).toBeNull();
    expect(reason("2026-12-25T22:00:00Z", { workingHours })).toBe(
      "outside working hours",
    );
  });

  it.each([
    ["2026-12-25T09:59:00Z", "outside working hours"], // Friday 11:59
    ["2026-12-25T10:00:00Z", null], // Friday 12:00
    ["2026-12-25T20:00:00Z", null], // Friday 22:00
    ["2026-12-25T20:01:00Z", "outside working hours"],
    ["2026-12-27T05:59:00Z", "outside working hours"], // Sunday 07:59
    ["2026-12-27T06:00:00Z", null], // Sunday 08:00
    ["2026-12-27T21:59:00Z", null], // Sunday 23:59
    ["2026-12-27T22:00:00Z", "outside working hours"], // Monday 00:00
  ])("at %s with different hours per day: %s", (instant, expected) => {
    const workingHours = {
      ...noHours,
      friday: { from: "12:00", to: "22:00" },
      sunday: { from: "08:00", to: "00:00" },
    };

    expect(reason(instant, { workingHours })).toBe(expected);
  });

  it("follows summer time", () => {
    expect(reason("2027-03-29T05:00:00Z", { workingHours: week })).toBeNull();
    expect(reason("2026-10-26T05:00:00Z", { workingHours: week })).toBe(
      "outside working hours",
    );
  });

  it("reads the hours in the given time zone", () => {
    const instant = "2026-12-25T06:30:00Z";

    expect(reason(instant, { workingHours: week })).toBeNull();
    expect(reason(instant, { workingHours: week }, "Europe/London")).toBe(
      "outside working hours",
    );
  });

  it("puts off before paused, and paused before the hours", () => {
    const saturday = "2026-12-26T10:00:00Z";
    const paused = {
      workingHours: week,
      pausedUntil: "2026-12-28T07:00:00.000Z",
    };

    expect(reason(saturday, { ...paused, enabled: false })).toBe("turned off");
    expect(reason(saturday, paused)).toBe("paused");
  });

  it("is paused until the moment the pause ends", () => {
    const pausedUntil = "2026-12-25T10:00:00.000Z";

    expect(reason("2026-12-25T09:59:59Z", { pausedUntil })).toBe("paused");
    expect(reason("2026-12-25T10:00:00Z", { pausedUntil })).toBeNull();
  });

  it.each([
    "2026-12-25T10:00:00Z",
    "2026-12-25T22:00:00Z",
    "2026-12-26T01:00:00Z",
  ])("is never quiet with the defaults, at %s", (instant) => {
    expect(reason(instant, {})).toBeNull();
  });
});

describe("pauseStartTime", () => {
  it("is the day's first working minute, or 06:00", () => {
    expect(pauseStartTime(week, "2026-12-25")).toBe("08:00");
    expect(pauseStartTime(week, "2026-12-26")).toBe("06:00");
    expect(pauseStartTime(null, "2026-12-25")).toBe("06:00");
  });
});

describe("pauseEnd", () => {
  // Saturday, 16:44 in Sofia.
  const saturday = "2026-12-26T14:44:00Z";
  const sundayHours = { ...week, sunday: { from: "08:00", to: "00:00" } };

  const end = (
    pause: PauseNotifications,
    workingHours: WorkingHours | null = null,
    now = saturday,
  ) => {
    const until = pauseEnd(pause, {
      workingHours,
      now: Temporal.Instant.from(now),
      timeZone: SOFIA,
    });
    return until && instantToIso(until);
  };

  const moment = (date: string, time: string) =>
    end({ until: "moment", date, time });

  it("ends an hour from now", () => {
    expect(end({ until: "hour" })).toBe("2026-12-26T15:44:00.000Z");
  });

  it("ends tomorrow when that day's hours start, or at 06:00", () => {
    const tomorrow = { until: "tomorrow" } as const;

    expect(end(tomorrow)).toBe("2026-12-27T04:00:00.000Z");
    expect(end(tomorrow, sundayHours)).toBe("2026-12-27T06:00:00.000Z");
    expect(end(tomorrow, week)).toBe("2026-12-27T04:00:00.000Z");
  });

  it("takes tomorrow from the date in the time zone", () => {
    expect(end({ until: "tomorrow" }, null, "2026-12-26T22:30:00Z")).toBe(
      "2026-12-28T04:00:00.000Z",
    );
  });

  it("ends at a chosen date and time", () => {
    expect(moment("2026-12-28", "09:00")).toBe("2026-12-28T07:00:00.000Z");
  });

  it("refuses a moment that is not ahead", () => {
    expect(moment("2026-12-26", "16:30")).toBeNull();
    expect(end({ until: "moment", date: "2026-12-26", time: "17:00" })).toBe(
      "2026-12-26T15:00:00.000Z",
    );
    expect(
      end(
        { until: "moment", date: "2026-12-26", time: "17:00" },
        null,
        "2026-12-26T15:00:00Z",
      ),
    ).toBeNull();
  });

  it("allows dates up to a year ahead", () => {
    expect(moment("2027-12-26", "09:00")).toBe("2027-12-26T07:00:00.000Z");
    expect(moment("2027-12-27", "09:00")).toBeNull();
  });

  it("moves a time the clocks skip to after the jump", () => {
    expect(moment("2027-03-28", "03:30")).toBe("2027-03-28T01:30:00.000Z");
  });
});
