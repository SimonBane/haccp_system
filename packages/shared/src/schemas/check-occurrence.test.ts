import { describe, expect, it } from "vitest";
import { startOfLocalDay, wallClockToInstant } from "../lib/timezone.js";
import {
  computeAvailableAt,
  computeDueAt,
  deriveOccurrenceState,
  isActiveRecord,
} from "./check-occurrence.js";
import { instantToIso } from "../lib/instant.js";

const DUE = Temporal.Instant.from("2026-08-19T08:00:00Z");

describe("deriveOccurrenceState", () => {
  it("is pending when there is no record and the deadline has not passed", () => {
    const result = deriveOccurrenceState({
      dueAt: DUE,
      now: Temporal.Instant.from("2026-08-19T07:00:00Z"),
      record: null,
    });

    expect(result).toEqual({ status: "pending", timeliness: null });
  });

  it("is missed once the deadline passes with no record", () => {
    const result = deriveOccurrenceState({
      dueAt: DUE,
      now: Temporal.Instant.from("2026-08-19T08:00:00Z"),
      record: null,
    });

    expect(result).toEqual({ status: "missed", timeliness: null });
  });

  it("is completed and on time when recorded at or before the deadline", () => {
    const result = deriveOccurrenceState({
      dueAt: DUE,
      now: Temporal.Instant.from("2026-08-19T09:00:00Z"),
      record: { recordedAt: DUE, voidedAt: null },
    });

    expect(result).toEqual({ status: "completed", timeliness: "on_time" });
  });

  it("is completed and late when recorded after the deadline", () => {
    const result = deriveOccurrenceState({
      dueAt: DUE,
      now: Temporal.Instant.from("2026-08-19T09:00:00Z"),
      record: {
        recordedAt: Temporal.Instant.from("2026-08-19T08:00:01Z"),
        voidedAt: null,
      },
    });

    expect(result).toEqual({ status: "completed", timeliness: "late" });
  });

  it("falls back to pending/missed for a voided record, as if none existed", () => {
    const pending = deriveOccurrenceState({
      dueAt: DUE,
      now: Temporal.Instant.from("2026-08-19T07:00:00Z"),
      record: {
        recordedAt: DUE,
        voidedAt: Temporal.Instant.from("2026-08-19T07:30:00Z"),
      },
    });
    expect(pending).toEqual({ status: "pending", timeliness: null });

    const missed = deriveOccurrenceState({
      dueAt: DUE,
      now: Temporal.Instant.from("2026-08-19T09:00:00Z"),
      record: {
        recordedAt: DUE,
        voidedAt: Temporal.Instant.from("2026-08-19T08:30:00Z"),
      },
    });
    expect(missed).toEqual({ status: "missed", timeliness: null });
  });
});

describe("isActiveRecord", () => {
  it("rejects null, undefined and voided records", () => {
    expect(isActiveRecord(null)).toBe(false);
    expect(isActiveRecord(undefined)).toBe(false);
    expect(isActiveRecord({ recordedAt: DUE, voidedAt: DUE })).toBe(false);
  });

  it("accepts a record with no void timestamp", () => {
    expect(isActiveRecord({ recordedAt: DUE, voidedAt: null })).toBe(true);
  });
});

describe("computeAvailableAt", () => {
  const TZ = "Europe/Sofia";

  it("opens completionOpensBeforeMinutes before the scheduled instant when that stays within the local day", () => {
    const scheduledInstant = wallClockToInstant("2026-08-19", "09:00", TZ);
    const startOfDay = startOfLocalDay("2026-08-19", TZ);

    const availableAt = computeAvailableAt({
      scheduledInstant,
      startOfLocalDay: startOfDay,
      completionOpensBeforeMinutes: 30,
    });

    expect(instantToIso(availableAt)).toBe(
      instantToIso(scheduledInstant.subtract({ milliseconds: 30 * 60_000 })),
    );
  });

  it("clamps to the start of the local day — a schedule never opens on the previous local date", () => {
    const scheduledInstant = wallClockToInstant("2026-08-19", "01:00", TZ);
    const startOfDay = startOfLocalDay("2026-08-19", TZ);

    const availableAt = computeAvailableAt({
      scheduledInstant,
      startOfLocalDay: startOfDay,
      completionOpensBeforeMinutes: 1440,
    });

    expect(availableAt.epochMilliseconds).toBe(startOfDay.epochMilliseconds);
  });

  it("is available from the start of the local day for the default 1440-minute offset", () => {
    const scheduledInstant = wallClockToInstant("2026-08-19", "08:00", TZ);
    const startOfDay = startOfLocalDay("2026-08-19", TZ);

    const availableAt = computeAvailableAt({
      scheduledInstant,
      startOfLocalDay: startOfDay,
      completionOpensBeforeMinutes: 1440,
    });

    expect(availableAt.epochMilliseconds).toBe(startOfDay.epochMilliseconds);
  });

  it("equals the scheduled instant for a zero-minute offset", () => {
    const scheduledInstant = wallClockToInstant("2026-08-19", "08:00", TZ);
    const startOfDay = startOfLocalDay("2026-08-19", TZ);

    const availableAt = computeAvailableAt({
      scheduledInstant,
      startOfLocalDay: startOfDay,
      completionOpensBeforeMinutes: 0,
    });

    expect(availableAt.epochMilliseconds).toBe(
      scheduledInstant.epochMilliseconds,
    );
  });

  it("resolves correctly across a Sofia DST spring-forward local day", () => {
    // 2026-03-29: Sofia springs forward at 03:00 -> 04:00 local.
    const scheduledInstant = wallClockToInstant("2026-03-29", "09:00", TZ);
    const startOfDay = startOfLocalDay("2026-03-29", TZ);

    const availableAt = computeAvailableAt({
      scheduledInstant,
      startOfLocalDay: startOfDay,
      completionOpensBeforeMinutes: 60,
    });

    expect(instantToIso(availableAt)).toBe(
      instantToIso(scheduledInstant.subtract({ milliseconds: 60 * 60_000 })),
    );
    expect(availableAt.epochMilliseconds).toBeGreaterThan(
      startOfDay.epochMilliseconds,
    );
  });
});

describe("computeDueAt", () => {
  const TZ = "Europe/Sofia";
  const scheduledInstant = wallClockToInstant("2026-08-19", "08:00", TZ);

  it("adds completionDueAfterMinutes to the scheduled instant", () => {
    const dueAt = computeDueAt({
      scheduledInstant,
      completionDueAfterMinutes: 90,
    });

    expect(dueAt && instantToIso(dueAt)).toBe(
      instantToIso(scheduledInstant.add({ milliseconds: 90 * 60_000 })),
    );
  });

  it("equals the scheduled instant for a zero-minute deadline", () => {
    const dueAt = computeDueAt({
      scheduledInstant,
      completionDueAfterMinutes: 0,
    });

    expect(dueAt?.epochMilliseconds).toBe(scheduledInstant.epochMilliseconds);
  });

  it("is null — Never overdue — for a null completionDueAfterMinutes", () => {
    expect(
      computeDueAt({ scheduledInstant, completionDueAfterMinutes: null }),
    ).toBeNull();
  });
});
