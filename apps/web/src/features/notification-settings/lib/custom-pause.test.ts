import type { WorkingHours } from "@haccp/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  customPauseRange,
  customPauseTimes,
  initialCustomPause,
  timeForDate,
} from "./custom-pause.js";

const TIME_ZONE = "Europe/Sofia";

/** A wall-clock moment in Sofia's winter, two hours ahead of UTC. */
const sofia = (time: string, date = "2026-12-26") => ({
  now: Temporal.Instant.from(`${date}T${time}:00+02:00`),
  timeZone: TIME_ZONE,
});

const sunday = (from: string | null): WorkingHours => ({
  monday: { from: "09:00", to: "17:00" },
  tuesday: null,
  wednesday: null,
  thursday: null,
  friday: null,
  saturday: null,
  sunday: from ? { from, to: "18:00" } : null,
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("customPauseTimes", () => {
  it.each([
    ["14:10", "14:30"],
    ["14:29", "14:30"],
    ["14:30", "15:00"],
  ])("starts today's list, at %s, with %s", (now, first) => {
    const times = customPauseTimes("2026-12-26", sofia(now));

    expect(times.at(0)).toBe(first);
    expect(times.at(-1)).toBe("23:30");
  });

  it("offers the last step until it comes", () => {
    expect(customPauseTimes("2026-12-26", sofia("23:29"))).toEqual(["23:30"]);
    expect(customPauseTimes("2026-12-26", sofia("23:30"))).toEqual([]);
  });

  it("offers every half hour of another day", () => {
    const times = customPauseTimes("2026-12-27", sofia("14:10"));

    expect(times).toHaveLength(48);
    expect(times.at(0)).toBe("00:00");
    expect(times.at(-1)).toBe("23:30");
  });

  it.each(["2026-12-25", ""])("offers nothing for %j", (date) => {
    expect(customPauseTimes(date, sofia("14:10"))).toEqual([]);
  });

  it("goes by the instant when the autumn change repeats an hour", () => {
    // 03:40 the first time; 03:00 comes round again, which the strings would miss.
    const at = {
      now: Temporal.Instant.from("2026-10-25T00:40:00Z"),
      timeZone: TIME_ZONE,
    };

    expect(customPauseTimes("2026-10-25", at).at(0)).toBe("03:00");
  });
});

describe("customPauseRange", () => {
  it("runs from today to a year ahead", () => {
    expect(customPauseRange(sofia("14:10"))).toEqual({
      min: "2026-12-26",
      max: "2027-12-26",
    });
  });

  it("starts tomorrow once today has no steps left", () => {
    expect(customPauseRange(sofia("23:30"))).toEqual({
      min: "2026-12-27",
      max: "2027-12-26",
    });
  });

  it("goes by the organization's day, not the UTC one", () => {
    const at = {
      now: Temporal.Instant.from("2026-12-26T22:30:00Z"),
      timeZone: TIME_ZONE,
    };

    expect(customPauseRange(at).min).toBe("2026-12-27");
  });
});

describe("initialCustomPause", () => {
  it.each<[string, WorkingHours | null, string]>([
    ["any time", null, "06:00"],
    ["Sunday from 8:00", sunday("08:00"), "08:00"],
    ["a free Sunday", sunday(null), "06:00"],
  ])("starts tomorrow, with %s, at %s", (_name, hours, time) => {
    expect(initialCustomPause(hours, sofia("14:10"))).toEqual({
      date: "2026-12-27",
      time,
    });
  });
});

describe("timeForDate", () => {
  it("takes the first time left when the chosen one has passed", () => {
    expect(timeForDate("2026-12-26", "06:00", sofia("14:10"))).toBe("14:30");
  });

  it("keeps a time the date still offers", () => {
    expect(timeForDate("2026-12-28", "06:00", sofia("14:10"))).toBe("06:00");
    expect(timeForDate("2026-12-26", "18:00", sofia("14:10"))).toBe("18:00");
  });

  it("keeps the time when the date offers nothing", () => {
    expect(timeForDate("2026-12-26", "06:00", sofia("23:30"))).toBe("06:00");
    expect(timeForDate("", "06:00", sofia("14:10"))).toBe("06:00");
  });
});

describe("a device in another time zone", () => {
  it("changes nothing", () => {
    const results = () => ({
      today: customPauseTimes("2026-12-26", sofia("14:10")),
      range: customPauseRange(sofia("23:30")),
      initial: initialCustomPause(sunday("08:00"), sofia("14:10")),
      time: timeForDate("2026-12-26", "06:00", sofia("14:10")),
    });
    const zone = () => new Intl.DateTimeFormat().resolvedOptions().timeZone;

    vi.stubEnv("TZ", "Europe/Sofia");
    const here = results();
    vi.stubEnv("TZ", "Pacific/Auckland");

    expect(zone()).toBe("Pacific/Auckland");
    expect(results()).toEqual(here);
    expect(here.today.at(0)).toBe("14:30");
    expect(here.range.min).toBe("2026-12-27");
  });
});
