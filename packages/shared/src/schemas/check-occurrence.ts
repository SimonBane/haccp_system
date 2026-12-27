import { z } from "zod";
import { isAfter, isBefore } from "../lib/instant.js";

export const occurrenceStatusSchema = z.enum([
  "pending",
  "completed",
  "missed",
]);

export type OccurrenceStatus = z.infer<typeof occurrenceStatusSchema>;

export const recordTimelinessSchema = z.enum(["on_time", "late"]);

export type RecordTimeliness = z.infer<typeof recordTimelinessSchema>;

export type ActiveRecordCandidate = {
  recordedAt: Temporal.Instant;
  voidedAt: Temporal.Instant | null;
};

/** A voided record does not satisfy its occurrence — reconciliation still protects the row, but status derivation treats it as absent. */
export function isActiveRecord(
  record: ActiveRecordCandidate | null | undefined,
): record is ActiveRecordCandidate {
  return record != null && record.voidedAt === null;
}

export type DerivedOccurrenceState = {
  status: OccurrenceStatus;
  timeliness: RecordTimeliness | null;
};

export function deriveOccurrenceState(params: {
  dueAt: Temporal.Instant;
  now: Temporal.Instant;
  record: ActiveRecordCandidate | null;
}): DerivedOccurrenceState {
  if (!isActiveRecord(params.record)) {
    return {
      status: !isBefore(params.now, params.dueAt) ? "missed" : "pending",
      timeliness: null,
    };
  }

  return {
    status: "completed",
    timeliness: !isAfter(params.record.recordedAt, params.dueAt)
      ? "on_time"
      : "late",
  };
}

/**
 * availableAt = max(start of the occurrence's local day, scheduled instant minus the opening
 * offset) — a schedule never opens on the previous local date, however wide the offset.
 */
export function computeAvailableAt(params: {
  scheduledInstant: Temporal.Instant;
  startOfLocalDay: Temporal.Instant;
  completionOpensBeforeMinutes: number;
}): Temporal.Instant {
  const candidate = params.scheduledInstant.subtract({
    minutes: params.completionOpensBeforeMinutes,
  });

  return isBefore(candidate, params.startOfLocalDay)
    ? params.startOfLocalDay
    : candidate;
}

/** Null completionDueAfterMinutes is the only persisted representation of "Never overdue". */
export function computeDueAt(params: {
  scheduledInstant: Temporal.Instant;
  completionDueAfterMinutes: number | null;
}): Temporal.Instant | null {
  if (params.completionDueAfterMinutes === null) return null;

  return params.scheduledInstant.add({
    minutes: params.completionDueAfterMinutes,
  });
}
