import { describe, expect, it } from "vitest";
import {
  DEFAULT_NOTIFICATION_SETTINGS,
  HALF_HOURS,
  pauseNotificationsSchema,
  updateNotificationSettingsSchema,
} from "./notification-settings.js";

const day = { from: "08:00", to: "18:00" };

const week = {
  monday: day,
  tuesday: day,
  wednesday: day,
  thursday: day,
  friday: day,
  saturday: null,
  sunday: null,
};

const updates = (update: unknown) =>
  updateNotificationSettingsSchema.safeParse(update).success;

const monday = (from: string, to: string) =>
  updates({ workingHours: { ...week, monday: { from, to } } });

describe("updating notification settings", () => {
  it("accepts ranges on the half hour, up to Midnight", () => {
    expect(monday("08:00", "18:00")).toBe(true);
    expect(monday("08:30", "17:30")).toBe(true);
    expect(monday("22:00", "00:00")).toBe(true);
    expect(monday("00:00", "00:00")).toBe(true);
  });

  it("accepts any time and either field alone", () => {
    expect(updates({ workingHours: null })).toBe(true);
    expect(updates({ enabled: false })).toBe(true);
  });

  it("refuses other minutes and ranges that do not end after they start", () => {
    expect(monday("08:15", "18:00")).toBe(false);
    expect(monday("08:00", "18:15")).toBe(false);
    expect(monday("18:00", "08:00")).toBe(false);
    expect(monday("08:00", "08:00")).toBe(false);
    expect(monday("08:00", "24:00")).toBe(false);
  });

  it("refuses seven days off, which would read back as any time", () => {
    const off = {
      monday: null,
      tuesday: null,
      wednesday: null,
      thursday: null,
      friday: null,
      saturday: null,
      sunday: null,
    };

    expect(updates({ workingHours: off })).toBe(false);
  });

  it("refuses a missing weekday", () => {
    const sixDays: Partial<typeof week> = { ...week };
    delete sixDays.sunday;

    expect(updates({ workingHours: sixDays })).toBe(false);
  });

  it("refuses an update with nothing in it", () => {
    expect(updates({})).toBe(false);
  });
});

describe("pausing notifications", () => {
  const pauses = (date: string, time: string) =>
    pauseNotificationsSchema.safeParse({ until: "moment", date, time }).success;

  it("accepts an hour, tomorrow, or a real date on the half hour", () => {
    expect(pauseNotificationsSchema.safeParse({ until: "hour" }).success).toBe(
      true,
    );
    expect(
      pauseNotificationsSchema.safeParse({ until: "tomorrow" }).success,
    ).toBe(true);
    expect(pauses("2026-12-28", "09:30")).toBe(true);
  });

  it("refuses a date that does not exist and other minutes", () => {
    expect(pauses("2026-02-30", "09:00")).toBe(false);
    expect(pauses("2026-12-28", "09:15")).toBe(false);
  });
});

describe("default notification settings", () => {
  it("are on, any time and not paused", () => {
    expect(DEFAULT_NOTIFICATION_SETTINGS).toEqual({
      enabled: true,
      workingHours: null,
      pausedUntil: null,
    });
  });
});

describe("HALF_HOURS", () => {
  it("lists every half hour of the day", () => {
    expect(HALF_HOURS).toHaveLength(48);
    expect(HALF_HOURS.slice(0, 2)).toEqual(["00:00", "00:30"]);
    expect(HALF_HOURS.at(-1)).toBe("23:30");
  });

  it("offers only times a pause accepts", () => {
    const refused = HALF_HOURS.filter(
      (time) =>
        !pauseNotificationsSchema.safeParse({
          until: "moment",
          date: "2026-12-27",
          time,
        }).success,
    );

    expect(refused).toEqual([]);
  });
});
