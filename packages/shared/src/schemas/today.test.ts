import { describe, expect, it } from "vitest";
import { currentInstant, instantToIso } from "../lib/instant.js";
import {
  buildTodayEntryItem,
  buildTodayCheckItemFromOccurrence,
  deriveRecordState,
  deriveTodayCheckStatusFromOccurrence,
  getWeekdayFromDate,
  RECORD_STATE,
  todayCheckItemSchema,
} from "./today.js";

const AVAILABLE_AT = Temporal.Instant.from("2026-01-15T00:00:00Z");
const DUE_AT = Temporal.Instant.from("2026-01-15T07:00:00Z");

describe("getWeekdayFromDate", () => {
  it("names the day of the week", () => {
    expect(getWeekdayFromDate("2026-12-26")).toBe("saturday");
    expect(getWeekdayFromDate("2027-01-01")).toBe("friday");
  });
});

describe("deriveRecordState", () => {
  it("is none when there is no record", () => {
    expect(deriveRecordState(null)).toBe(RECORD_STATE.NONE);
  });

  it("is active when the record is not voided", () => {
    expect(deriveRecordState({ recordedAt: DUE_AT, voidedAt: null })).toBe(
      RECORD_STATE.ACTIVE,
    );
  });

  it("is voided when the record has a voidedAt", () => {
    expect(
      deriveRecordState({ recordedAt: DUE_AT, voidedAt: currentInstant() }),
    ).toBe(RECORD_STATE.VOIDED);
  });
});

describe("deriveTodayCheckStatusFromOccurrence", () => {
  it("is upcoming before availableAt with no active record", () => {
    expect(
      deriveTodayCheckStatusFromOccurrence({
        recordState: RECORD_STATE.NONE,
        availableAt: AVAILABLE_AT,
        dueAt: DUE_AT,
        now: Temporal.Instant.from("2026-01-14T23:00:00Z"),
      }),
    ).toBe("upcoming");
  });

  it("is pending at exactly availableAt with no active record", () => {
    expect(
      deriveTodayCheckStatusFromOccurrence({
        recordState: RECORD_STATE.NONE,
        availableAt: AVAILABLE_AT,
        dueAt: DUE_AT,
        now: AVAILABLE_AT,
      }),
    ).toBe("pending");
  });

  it("is pending between availableAt and a finite deadline with no active record", () => {
    expect(
      deriveTodayCheckStatusFromOccurrence({
        recordState: RECORD_STATE.NONE,
        availableAt: AVAILABLE_AT,
        dueAt: DUE_AT,
        now: Temporal.Instant.from("2026-01-15T06:00:00Z"),
      }),
    ).toBe("pending");
  });

  it("is overdue once a finite deadline passes with no active record", () => {
    expect(
      deriveTodayCheckStatusFromOccurrence({
        recordState: RECORD_STATE.NONE,
        availableAt: AVAILABLE_AT,
        dueAt: DUE_AT,
        now: DUE_AT,
      }),
    ).toBe("overdue");
  });

  it("is overdue for a voided record past the deadline, same as none", () => {
    expect(
      deriveTodayCheckStatusFromOccurrence({
        recordState: RECORD_STATE.VOIDED,
        availableAt: AVAILABLE_AT,
        dueAt: DUE_AT,
        now: Temporal.Instant.from("2026-01-15T08:00:00Z"),
      }),
    ).toBe("overdue");
  });

  it("is completed for an active record regardless of the deadline", () => {
    expect(
      deriveTodayCheckStatusFromOccurrence({
        recordState: RECORD_STATE.ACTIVE,
        availableAt: AVAILABLE_AT,
        dueAt: DUE_AT,
        now: Temporal.Instant.from("2026-01-15T09:00:00Z"),
      }),
    ).toBe("completed");
  });

  it("never becomes overdue for a no-deadline occurrence, however late", () => {
    expect(
      deriveTodayCheckStatusFromOccurrence({
        recordState: RECORD_STATE.NONE,
        availableAt: AVAILABLE_AT,
        dueAt: null,
        now: Temporal.Instant.from("2026-02-15T09:00:00Z"),
      }),
    ).toBe("pending");
  });

  it("is upcoming for a no-deadline occurrence before it opens", () => {
    expect(
      deriveTodayCheckStatusFromOccurrence({
        recordState: RECORD_STATE.NONE,
        availableAt: AVAILABLE_AT,
        dueAt: null,
        now: Temporal.Instant.from("2026-01-14T23:00:00Z"),
      }),
    ).toBe("upcoming");
  });
});

describe("buildTodayCheckItemFromOccurrence", () => {
  const BASE = {
    occurrenceId: "00000000-0000-4000-8000-00000000000a",
    recordId: null,
    checkScheduleId: "00000000-0000-4000-8000-00000000000t",
    title: "Check walk-in fridge",
    checkVersionId: "00000000-0000-4000-8000-00000000000f",
    targetId: "00000000-0000-4000-8000-00000000000e",
    targetName: "Walk-in fridge",
    resolvedLimits: { temperature: { min: 0, max: 5 } },
    scheduledTime: "07:00",
    date: "2026-01-15",
    availableAt: AVAILABLE_AT,
    dueAt: DUE_AT,
  };

  it("reports a voided record as uncompleted with recordState voided", () => {
    const item = buildTodayCheckItemFromOccurrence({
      ...BASE,
      now: Temporal.Instant.from("2026-01-15T08:00:00Z"),
      record: {
        recordedAt: DUE_AT,
        voidedAt: Temporal.Instant.from("2026-01-15T07:30:00Z"),
      },
      recordedBy: { id: "u1", firstName: "Ann", lastName: "Lee" },
      answers: {
        result: "pass",
        values: {
          temperature: {
            type: "measurement",
            value: 3.1,
            unit: "celsius",
            min: 0,
            max: 5,
            fails: false,
          },
        },
        corrective: null,
      },
    });

    expect(item.recordState).toBe("voided");
    expect(item.status).toBe("overdue");
    expect(item.completedAt).toBeNull();
    expect(item.completedBy).toBeNull();
    expect(item.result).toBeNull();
    expect(item.values).toBeNull();
  });

  it("carries what was done about a failure for an active record only", () => {
    const corrective = {
      answers: [{ id: "a_moved", label: "Moved product" }],
      note: null,
    };
    const answers = { result: "fail" as const, values: {}, corrective };
    const recordedAt = Temporal.Instant.from("2026-01-15T06:55:00Z");
    const build = (voidedAt: Temporal.Instant | null) =>
      buildTodayCheckItemFromOccurrence({
        ...BASE,
        now: Temporal.Instant.from("2026-01-15T08:00:00Z"),
        record: { recordedAt, voidedAt },
        recordedBy: null,
        answers,
      });

    expect(build(null).corrective).toEqual(corrective);
    expect(build(recordedAt).corrective).toBeNull();
    expect(build(null)).not.toHaveProperty("correctiveAction");
  });

  it("carries the answers for an active record", () => {
    const recordedAt = Temporal.Instant.from("2026-01-15T06:55:00Z");
    const item = buildTodayCheckItemFromOccurrence({
      ...BASE,
      now: Temporal.Instant.from("2026-01-15T08:00:00Z"),
      record: { recordedAt, voidedAt: null },
      recordedBy: { id: "u1", firstName: "Ann", lastName: "Lee" },
      answers: {
        result: "pass",
        values: {
          temperature: {
            type: "measurement",
            value: 3.1,
            unit: "celsius",
            min: 0,
            max: 5,
            fails: false,
          },
        },
        corrective: null,
      },
    });

    expect(item.recordState).toBe("active");
    expect(item.status).toBe("completed");
    expect(item.completedAt).toBe(instantToIso(recordedAt));
    expect(item.completedBy).toEqual({
      id: "u1",
      firstName: "Ann",
      lastName: "Lee",
    });
    expect(item.result).toBe("pass");
    expect(item.values?.temperature).toMatchObject({
      value: 3.1,
      fails: false,
    });
  });

  it("derives upcoming/pending/overdue by availableAt and dueAt when there is no record", () => {
    const upcoming = buildTodayCheckItemFromOccurrence({
      ...BASE,
      now: Temporal.Instant.from("2026-01-14T23:00:00Z"),
      record: null,
      recordedBy: null,
    });
    const pending = buildTodayCheckItemFromOccurrence({
      ...BASE,
      now: Temporal.Instant.from("2026-01-15T06:00:00Z"),
      record: null,
      recordedBy: null,
    });
    const overdue = buildTodayCheckItemFromOccurrence({
      ...BASE,
      now: Temporal.Instant.from("2026-01-15T07:30:00Z"),
      record: null,
      recordedBy: null,
    });

    expect(upcoming.status).toBe("upcoming");
    expect(pending.status).toBe("pending");
    expect(overdue.status).toBe("overdue");
    expect(pending.recordState).toBe("none");
  });

  it("serializes availableAt and a null dueAt for a Never overdue occurrence", () => {
    const item = buildTodayCheckItemFromOccurrence({
      ...BASE,
      dueAt: null,
      now: Temporal.Instant.from("2026-03-01T09:00:00Z"),
      record: null,
      recordedBy: null,
    });

    expect(item.availableAt).toBe(instantToIso(AVAILABLE_AT));
    expect(item.dueAt).toBeNull();
    expect(item.status).toBe("pending");
  });
});

describe("Today contracts — removed M0 fields", () => {
  it("does not expose organizationId, timeZone, or Snapshot-suffixed keys on a Today row", () => {
    const keys = Object.keys(todayCheckItemSchema.shape);

    expect(keys).not.toContain("organizationId");
    expect(keys).not.toContain("timeZone");
    expect(keys.some((key) => key.endsWith("Snapshot"))).toBe(false);
  });
});

describe("buildTodayEntryItem", () => {
  it("builds a completed on-demand item keyed by its record", () => {
    const createdAt = Temporal.Instant.from("2026-01-15T09:05:00Z");
    const recordedAt = Temporal.Instant.from("2026-01-15T09:20:00Z");
    const item = buildTodayEntryItem({
      recordId: "00000000-0000-4000-8000-00000000000b",
      title: "Cooling log",
      checkVersionId: "00000000-0000-4000-8000-00000000000f",
      targetId: null,
      targetName: null,
      resolvedLimits: {},
      entryDate: "2026-01-15",
      entryTime: "14:40",
      createdAt,
      recordedAt,
      recordedBy: {
        id: "00000000-0000-4000-8000-00000000000d",
        firstName: "Ann",
        lastName: "Lee",
      },
      answers: { result: "pass", values: {}, corrective: null },
    });

    expect(todayCheckItemSchema.parse(item)).toMatchObject({
      kind: "on_demand",
      occurrenceId: null,
      checkScheduleId: null,
      recordId: "00000000-0000-4000-8000-00000000000b",
      scheduledTime: "14:40",
      timeSlot: "afternoon",
      status: "completed",
      availableAt: instantToIso(createdAt),
      completedAt: instantToIso(recordedAt),
    });
  });
});
