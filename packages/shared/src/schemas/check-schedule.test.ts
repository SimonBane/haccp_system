import { describe, expect, it } from "vitest";
import {
  scheduleFieldsSchema,
  CHECK_SCHEDULE_COMPLETION_DUE_AFTER_DEFAULT_MINUTES,
  CHECK_SCHEDULE_COMPLETION_MINUTES_MAX,
  CHECK_SCHEDULE_COMPLETION_MINUTES_MIN,
  CHECK_SCHEDULE_COMPLETION_OPENS_BEFORE_DEFAULT_MINUTES,
  CHECK_SCHEDULE_MAX_SCHEDULED_TIMES,
} from "./check-schedule.js";

const TARGET_A = "22222222-2222-4222-8222-222222222222";

function baseInput(overrides: Record<string, unknown> = {}) {
  return {
    weekdays: ["monday"],
    scheduledTimes: ["08:00"],
    ...overrides,
  };
}

describe("completion window bounds", () => {
  it("defaults completionOpensBeforeMinutes to 1440 and completionDueAfterMinutes to 0 when omitted", () => {
    const parsed = scheduleFieldsSchema.parse(baseInput());

    expect(parsed.completionOpensBeforeMinutes).toBe(
      CHECK_SCHEDULE_COMPLETION_OPENS_BEFORE_DEFAULT_MINUTES,
    );
    expect(parsed.completionDueAfterMinutes).toBe(
      CHECK_SCHEDULE_COMPLETION_DUE_AFTER_DEFAULT_MINUTES,
    );
  });

  it("accepts the full 0-1440 minute range for completionOpensBeforeMinutes", () => {
    expect(
      scheduleFieldsSchema.safeParse(
        baseInput({
          completionOpensBeforeMinutes: CHECK_SCHEDULE_COMPLETION_MINUTES_MIN,
        }),
      ).success,
    ).toBe(true);
    expect(
      scheduleFieldsSchema.safeParse(
        baseInput({
          completionOpensBeforeMinutes: CHECK_SCHEDULE_COMPLETION_MINUTES_MAX,
        }),
      ).success,
    ).toBe(true);
  });

  it("rejects completionOpensBeforeMinutes outside 0-1440", () => {
    expect(
      scheduleFieldsSchema.safeParse(
        baseInput({ completionOpensBeforeMinutes: -1 }),
      ).success,
    ).toBe(false);
    expect(
      scheduleFieldsSchema.safeParse(
        baseInput({ completionOpensBeforeMinutes: 1441 }),
      ).success,
    ).toBe(false);
  });

  it("rejects a non-integer completionOpensBeforeMinutes", () => {
    expect(
      scheduleFieldsSchema.safeParse(
        baseInput({ completionOpensBeforeMinutes: 30.5 }),
      ).success,
    ).toBe(false);
  });

  it("accepts the full 0-1440 minute range for a finite completionDueAfterMinutes", () => {
    expect(
      scheduleFieldsSchema.safeParse(
        baseInput({
          completionDueAfterMinutes: CHECK_SCHEDULE_COMPLETION_MINUTES_MIN,
        }),
      ).success,
    ).toBe(true);
    expect(
      scheduleFieldsSchema.safeParse(
        baseInput({
          completionDueAfterMinutes: CHECK_SCHEDULE_COMPLETION_MINUTES_MAX,
        }),
      ).success,
    ).toBe(true);
  });

  it("rejects completionDueAfterMinutes outside 0-1440", () => {
    expect(
      scheduleFieldsSchema.safeParse(
        baseInput({ completionDueAfterMinutes: -1 }),
      ).success,
    ).toBe(false);
    expect(
      scheduleFieldsSchema.safeParse(
        baseInput({ completionDueAfterMinutes: 1441 }),
      ).success,
    ).toBe(false);
  });

  it("rejects a non-integer completionDueAfterMinutes", () => {
    expect(
      scheduleFieldsSchema.safeParse(
        baseInput({ completionDueAfterMinutes: 15.5 }),
      ).success,
    ).toBe(false);
  });

  it("accepts a null completionDueAfterMinutes as Never overdue, with no second flag required", () => {
    const parsed = scheduleFieldsSchema.parse(
      baseInput({ completionDueAfterMinutes: null }),
    );

    expect(parsed.completionDueAfterMinutes).toBeNull();
  });

  it("never accepts a null completionOpensBeforeMinutes — only the deadline can be absent", () => {
    expect(
      scheduleFieldsSchema.safeParse(
        baseInput({ completionOpensBeforeMinutes: null }),
      ).success,
    ).toBe(false);
  });
});

describe("targets", () => {
  it("defaults to no targets", () => {
    expect(scheduleFieldsSchema.parse(baseInput()).targets).toEqual([]);
  });

  it("drops anything but the target id from a link", () => {
    const parsed = scheduleFieldsSchema.parse(
      baseInput({
        targets: [
          {
            targetId: TARGET_A,
            limitOverrides: { temperature: { min: 0, max: 2 } },
          },
        ],
      }),
    );

    expect(parsed.targets).toEqual([{ targetId: TARGET_A }]);
  });

  it("rejects the same target twice", () => {
    expect(
      scheduleFieldsSchema.safeParse(
        baseInput({
          targets: [{ targetId: TARGET_A }, { targetId: TARGET_A }],
        }),
      ).success,
    ).toBe(false);
  });
});

describe("scheduled times", () => {
  const hourly = Array.from(
    { length: 12 },
    (_, i) => `${String(i + 8).padStart(2, "0")}:00`,
  );

  it("accepts a check every hour across a trading day", () => {
    expect(CHECK_SCHEDULE_MAX_SCHEDULED_TIMES).toBe(12);
    expect(
      scheduleFieldsSchema.safeParse(baseInput({ scheduledTimes: hourly }))
        .success,
    ).toBe(true);
  });

  it("rejects more than the maximum", () => {
    const tooMany = [...hourly, "23:00"];
    expect(
      scheduleFieldsSchema.safeParse(baseInput({ scheduledTimes: tooMany }))
        .success,
    ).toBe(false);
  });
});
