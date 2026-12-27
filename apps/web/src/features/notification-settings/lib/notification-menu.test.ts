import {
  DEFAULT_NOTIFICATION_SETTINGS,
  type NotificationSettings,
  type WorkingHours,
  instantToIso,
} from "@haccp/shared";
import { describe, expect, it } from "vitest";
import {
  menuStatus,
  notificationMenuState,
  pausedUntil,
} from "./notification-menu.js";

const NOW = Temporal.Instant.from("2026-12-26T14:44:00Z");
const LATER = "2026-12-26T15:44:00.000Z";

const HOURS: WorkingHours = {
  monday: { from: "08:00", to: "18:00" },
  tuesday: null,
  wednesday: null,
  thursday: null,
  friday: null,
  saturday: null,
  sunday: null,
};

const settings = (
  change: Partial<NotificationSettings> = {},
): NotificationSettings => ({ ...DEFAULT_NOTIFICATION_SETTINGS, ...change });

const state = (
  change: Partial<Parameters<typeof notificationMenuState>[0]> = {},
) =>
  notificationMenuState({
    settings: settings(),
    isError: false,
    blocked: false,
    now: NOW,
    ...change,
  });

describe("notificationMenuState", () => {
  it("is on, and says whether working hours are set", () => {
    expect(state()).toEqual({ kind: "on", hasHours: false });
    expect(state({ settings: settings({ workingHours: HOURS }) })).toEqual({
      kind: "on",
      hasHours: true,
    });
  });

  it("is paused until a moment still ahead", () => {
    expect(state({ settings: settings({ pausedUntil: LATER }) })).toEqual({
      kind: "paused",
      until: Temporal.Instant.from(LATER),
    });
  });

  it.each([instantToIso(NOW), "2026-12-26T14:00:00.000Z"])(
    "is on once the pause has ended, as at %s",
    (until) => {
      expect(state({ settings: settings({ pausedUntil: until }) })).toEqual({
        kind: "on",
        hasHours: false,
      });
    },
  );

  it("is off before anything else", () => {
    const off = settings({ enabled: false, pausedUntil: LATER });

    expect(state({ settings: off, blocked: true })).toEqual({ kind: "off" });
    expect(state({ settings: off })).toEqual({ kind: "off" });
  });

  it("is blocked before paused", () => {
    expect(
      state({ settings: settings({ pausedUntil: LATER }), blocked: true }),
    ).toEqual({ kind: "blocked" });
  });

  it.each([false, true])(
    "is blocked even without settings, with isError %s",
    (isError) => {
      expect(state({ settings: undefined, isError, blocked: true })).toEqual({
        kind: "blocked",
      });
    },
  );

  it("is loading or failed without settings", () => {
    expect(state({ settings: undefined })).toEqual({ kind: "loading" });
    expect(state({ settings: undefined, isError: true })).toEqual({
      kind: "failed",
    });
  });
});

describe("menuStatus", () => {
  const ready = { deviceSetUp: true };
  const notReady = { deviceSetUp: false };

  it("tells blocked from off", () => {
    expect(menuStatus({ kind: "blocked" }, notReady)).toBe("blocked");
    expect(menuStatus({ kind: "off" }, ready)).toBe("off");
  });

  it("doesn't claim to be on where the device isn't set up", () => {
    expect(menuStatus({ kind: "on", hasHours: false }, ready)).toBe("on");
    expect(menuStatus({ kind: "on", hasHours: false }, notReady)).toBeNull();
  });

  it("is paused on every device", () => {
    expect(menuStatus({ kind: "paused", until: NOW }, notReady)).toBe("paused");
  });

  it("says nothing before settings are known", () => {
    expect(menuStatus({ kind: "loading" }, ready)).toBeNull();
    expect(menuStatus({ kind: "failed" }, ready)).toBeNull();
  });
});

describe("pausedUntil", () => {
  const at = { now: NOW, timeZone: "Europe/Sofia", locale: "en" };
  const until = (instant: string, locale = "en") =>
    pausedUntil(Temporal.Instant.from(instant), { ...at, locale });

  it("names a time today without a leading zero", () => {
    expect(until("2026-12-26T15:44:00Z")).toEqual({
      day: "today",
      time: "17:44",
    });
  });

  it("names tomorrow", () => {
    expect(until("2026-12-27T04:00:00Z")).toEqual({
      day: "tomorrow",
      time: "6:00",
    });
  });

  it.each([
    ["en", "Dec 28"],
    ["bg", "28 декември"],
  ])("gives the date after tomorrow in %s", (locale, date) => {
    expect(until("2026-12-28T04:00:00Z", locale)).toEqual({
      day: "later",
      time: "6:00",
      date,
    });
  });

  it("goes by the organization's day, not the UTC one", () => {
    expect(until("2026-12-26T22:30:00Z")).toEqual({
      day: "tomorrow",
      time: "0:30",
    });
  });
});
