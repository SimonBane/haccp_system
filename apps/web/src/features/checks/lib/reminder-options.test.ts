import { describe, expect, it } from "vitest";
import {
  addReminder,
  formatReminderOffset,
  unusedReminderGroups,
  type ReminderLabels,
} from "./reminder-options";

const labels: ReminderLabels = {
  duration: (minutes) => (minutes === 60 ? "1 h" : `${minutes} min`),
  before: (duration) => `${duration} before`,
  after: (duration) => `${duration} after`,
  atTime: "At the check time",
};

describe("reminder options", () => {
  it("offers the options before, at and after the time, in time order", () => {
    expect(unusedReminderGroups([])).toEqual([
      [-60, -30, -10, -5],
      [0],
      [5, 10, 30, 60],
    ]);
  });

  it("leaves out a group with nothing left to pick", () => {
    expect(unusedReminderGroups([-10, 0])).toEqual([
      [-60, -30, -5],
      [5, 10, 30, 60],
    ]);
  });

  it("adds in time order and ignores one already picked", () => {
    expect(addReminder([-10, 30], 0)).toEqual([-10, 0, 30]);
    expect(addReminder([-10, 30], 30)).toEqual([-10, 30]);
  });

  it("keeps a saved offset that is not an option", () => {
    expect(addReminder([-45], -60)).toEqual([-60, -45]);
    expect(formatReminderOffset(-45, labels)).toBe("45 min before");
  });

  it("names before, at and after", () => {
    expect(formatReminderOffset(-60, labels)).toBe("1 h before");
    expect(formatReminderOffset(0, labels)).toBe("At the check time");
    expect(formatReminderOffset(5, labels)).toBe("5 min after");
  });
});
