import { describe, expect, it } from "vitest";
import {
  buildTimeline,
  daysForMode,
  daysForPreset,
  daysModeOf,
  detectRepeatInterval,
  matchDayPreset,
  minutesToTime,
  opensAt,
  overdueAt,
  smallestGap,
  windowsOverlap,
} from "./schedule";

describe("detectRepeatInterval", () => {
  it("finds an offered interval in evenly spaced times, in any order", () => {
    expect(detectRepeatInterval(["13:00", "11:00", "15:00"])).toBe(120);
  });

  it("needs three times and an even, offered gap", () => {
    expect(detectRepeatInterval(["08:00", "10:00"])).toBeNull();
    expect(detectRepeatInterval(["08:00", "10:00", "13:00"])).toBeNull();
    expect(detectRepeatInterval(["08:00", "08:45", "09:30"])).toBeNull();
  });
});

describe("day presets", () => {
  it("matches the presets regardless of order", () => {
    expect(matchDayPreset(daysForPreset("every"))).toBe("every");
    expect(
      matchDayPreset(["friday", "monday", "tuesday", "wednesday", "thursday"]),
    ).toBe("weekdays");
    expect(matchDayPreset(["sunday", "saturday"])).toBe("weekends");
    expect(matchDayPreset(["monday"])).toBeNull();
  });
});

describe("daysForMode", () => {
  it("gives a preset its days", () => {
    expect(daysForMode("every")).toEqual(daysForPreset("every"));
    expect(daysForMode("weekdays")).toEqual(daysForPreset("weekdays"));
  });

  it("starts custom with no days picked", () => {
    expect(daysForMode("custom")).toEqual([]);
  });
});

describe("daysModeOf", () => {
  it("reads all seven custom days as every day", () => {
    expect(
      daysModeOf([
        "sunday",
        "saturday",
        "friday",
        "thursday",
        "wednesday",
        "tuesday",
        "monday",
      ]),
    ).toBe("every");
  });

  it("reads Monday to Friday as weekdays", () => {
    expect(
      daysModeOf(["friday", "monday", "tuesday", "wednesday", "thursday"]),
    ).toBe("weekdays");
  });

  it("reads weekends, single days and no days as custom", () => {
    expect(daysModeOf(["saturday", "sunday"])).toBe("custom");
    expect(daysModeOf(["monday", "wednesday"])).toBe("custom");
    expect(daysModeOf([])).toBe("custom");
  });
});

describe("windows", () => {
  it("measures the smallest gap between checks", () => {
    expect(smallestGap(["08:00", "14:00", "10:00"])).toBe(120);
    expect(smallestGap(["08:00"])).toBeNull();
  });

  it("overlaps when a window is longer than the gap, but never with no deadline", () => {
    expect(windowsOverlap(["08:00", "10:00"], 30, 60)).toBe(false);
    expect(windowsOverlap(["08:00", "10:00"], 60, 120)).toBe(true);
    expect(windowsOverlap(["08:00", "10:00"], 60, null)).toBe(false);
  });

  it("clamps opening and overdue times to the same day", () => {
    expect(opensAt("00:15", 30)).toBe("00:00");
    expect(opensAt("08:00", 30)).toBe("07:30");
    expect(overdueAt("23:30", 60)).toBe("23:59");
    expect(minutesToTime(-30)).toBe("23:30");
  });
});

describe("buildTimeline", () => {
  it("places marks and window bars as percentages of the day", () => {
    const { marks, bars } = buildTimeline(["12:00"], {
      opensBefore: 60,
      dueAfter: 60,
    });
    expect(marks).toEqual([{ time: "12:00", left: 50 }]);
    expect(bars[0]?.left).toBeCloseTo((11 / 24) * 100);
    expect(bars[0]?.width).toBeCloseTo((2 / 24) * 100);
  });

  it("draws no bars without a window and runs to midnight with no deadline", () => {
    expect(buildTimeline(["12:00"], null).bars).toEqual([]);
    const { bars } = buildTimeline(["12:00"], {
      opensBefore: 0,
      dueAfter: null,
    });
    expect(bars[0]?.left + bars[0].width).toBeCloseTo(100);
  });

  it("draws a start-of-day window from the check, not from midnight", () => {
    const { bars } = buildTimeline(["18:00"], {
      opensBefore: 1440,
      dueAfter: 60,
    });
    expect(bars[0]?.left).toBeCloseTo((18 / 24) * 100);
    expect(bars[0]?.width).toBeCloseTo((1 / 24) * 100);
  });

  it("draws no bar for a start-of-day window that is due on time", () => {
    expect(
      buildTimeline(["18:00"], { opensBefore: 1440, dueAfter: 0 }).bars,
    ).toEqual([]);
  });
});
