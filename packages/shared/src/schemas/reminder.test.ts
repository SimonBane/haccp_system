import { describe, expect, it } from "vitest";
import { checkRemindersSchema } from "./reminder.js";

const parses = (...offsets: number[]) =>
  checkRemindersSchema.safeParse(
    offsets.map((offsetMinutes) => ({ offsetMinutes })),
  ).success;

describe("check reminders", () => {
  it("accepts offsets before, at and after the check time, up to a day away", () => {
    expect(parses(-1440, -10, 0, 30, 1440)).toBe(true);
  });

  it("refuses offsets beyond a day, fractions and repeats", () => {
    expect(parses(-1441)).toBe(false);
    expect(parses(1441)).toBe(false);
    expect(parses(10.5)).toBe(false);
    expect(parses(-10, -10)).toBe(false);
  });

  it("accepts at most five", () => {
    expect(parses(-30, -10, -5, 0, 5)).toBe(true);
    expect(parses(-30, -10, -5, 0, 5, 10)).toBe(false);
  });
});
