import { describe, expect, it } from "vitest";
import {
  CHECK_MAX_SCHEDULES,
  createCheckSchema,
  updateCheckSchema,
} from "./check-save.js";

const SCHEDULE_ID = "33333333-3333-4333-8333-333333333333";

const check = {
  name: "Fridge check",
  category: "temperature",
  appliesTo: "location",
  definition: {
    fields: [{ id: "done", type: "checkbox", label: "Done", required: true }],
    correctiveAction: "off",
  },
};

const schedule = (id?: string) => ({
  ...(id ? { id } : {}),
  weekdays: ["monday"],
  scheduledTimes: ["08:00"],
});

describe("check save", () => {
  it("defaults to a scheduled check with no schedules", () => {
    const parsed = createCheckSchema.parse(check);

    expect(parsed.onDemand).toBe(false);
    expect(parsed.schedules).toEqual([]);
  });

  it("refuses schedules on a check logged when needed", () => {
    const result = createCheckSchema.safeParse({
      ...check,
      onDemand: true,
      schedules: [schedule()],
    });

    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["schedules"]);
  });

  it("accepts up to the maximum number of schedules", () => {
    const parses = (count: number) =>
      createCheckSchema.safeParse({
        ...check,
        schedules: Array.from({ length: count }, () => schedule()),
      }).success;

    expect(CHECK_MAX_SCHEDULES).toBe(10);
    expect(parses(CHECK_MAX_SCHEDULES)).toBe(true);
    expect(parses(CHECK_MAX_SCHEDULES + 1)).toBe(false);
  });

  it("refuses the same schedule twice", () => {
    const result = createCheckSchema.safeParse({
      ...check,
      schedules: [schedule(SCHEDULE_ID), schedule(SCHEDULE_ID)],
    });

    expect(result.success).toBe(false);
  });

  it("needs the base the draft was opened from to save over a check", () => {
    expect(
      updateCheckSchema.safeParse({ ...check, schedules: [] }).success,
    ).toBe(false);
    expect(
      updateCheckSchema.safeParse({
        ...check,
        schedules: [schedule(SCHEDULE_ID)],
        base: {
          updatedAt: "2026-12-01T08:00:00.000Z",
          schedules: [
            { id: SCHEDULE_ID, updatedAt: "2026-12-01T08:00:00.000Z" },
          ],
        },
      }).success,
    ).toBe(true);
  });

  describe("reminders", () => {
    const base = { updatedAt: "2026-12-01T08:00:00.000Z", schedules: [] };

    it("defaults a new check to no reminders", () => {
      expect(createCheckSchema.parse(check).reminders).toEqual([]);
    });

    it("tells a save that leaves reminders out from one that clears them", () => {
      expect(
        updateCheckSchema.parse({ ...check, base }).reminders,
      ).toBeUndefined();
      expect(
        updateCheckSchema.parse({ ...check, base, reminders: [] }).reminders,
      ).toEqual([]);
    });

    it("refuses reminders on a check with no schedule", () => {
      const draft = {
        ...check,
        schedules: [],
        reminders: [{ offsetMinutes: -10 }],
      };
      const created = createCheckSchema.safeParse(draft);
      const updated = updateCheckSchema.safeParse({ ...draft, base });

      expect(created.error?.issues[0]?.path).toEqual(["reminders"]);
      expect(updated.error?.issues[0]?.path).toEqual(["reminders"]);
      expect(
        createCheckSchema.safeParse({ ...draft, schedules: [schedule()] })
          .success,
      ).toBe(true);
    });
  });
});
