import type { FormDefinition, ResolvedLimits } from "@haccp/shared";
import { and, eq, isNotNull, isNull, or } from "drizzle-orm";
import type { DbClient } from "../../core/db/client.js";
import { checkVersions } from "../../core/db/schema/check-versions.js";
import { checkOccurrences } from "../../core/db/schema/check-occurrences.js";
import { checkSchedules } from "../../core/db/schema/check-schedules.js";
import {
  checkRecordDeviationAnswers,
  checkRecordDeviations,
  type NewCheckRecordDeviation,
  type NewCheckRecordDeviationAnswer,
} from "../../core/db/schema/check-record-deviations.js";
import {
  checkRecordReadings,
  type NewCheckRecordReading,
} from "../../core/db/schema/check-record-readings.js";
import {
  checkRecords,
  type NewCheckRecord,
  type CheckRecord,
} from "../../core/db/schema/check-records.js";

export type OccurrenceForRecording = {
  id: string;
  locationId: string;
  checkScheduleId: string;
  title: string;
  targetId: string | null;
  targetName: string | null;
  targetAreaId: string | null;
  targetAreaName: string | null;
  occurrenceDate: string;
  scheduledTime: string;
  availableAt: Temporal.Instant;
  checkVersionId: string;
  definition: FormDefinition;
  resolvedLimits: ResolvedLimits;
};

export type RecordForWrite = {
  record: CheckRecord;
  definition: FormDefinition;
  /** Null for an on-demand record, which has no opening time to respect. */
  availableAt: Temporal.Instant | null;
};

export const checkRecordRepository = {
  async findOccurrenceForRecording(
    db: DbClient,
    scope: { locationId: string; occurrenceId: string },
  ): Promise<OccurrenceForRecording | null> {
    const [row] = await db
      .select({
        id: checkOccurrences.id,
        locationId: checkOccurrences.locationId,
        checkScheduleId: checkOccurrences.checkScheduleId,
        title: checkOccurrences.title,
        targetId: checkOccurrences.targetId,
        targetName: checkOccurrences.targetName,
        targetAreaId: checkOccurrences.targetAreaId,
        targetAreaName: checkOccurrences.targetAreaName,
        occurrenceDate: checkOccurrences.occurrenceDate,
        scheduledTime: checkOccurrences.scheduledTime,
        availableAt: checkOccurrences.availableAt,
        checkVersionId: checkOccurrences.checkVersionId,
        definition: checkVersions.definition,
        resolvedLimits: checkOccurrences.resolvedLimits,
      })
      .from(checkOccurrences)
      .innerJoin(
        checkVersions,
        eq(checkVersions.id, checkOccurrences.checkVersionId),
      )
      .innerJoin(
        checkSchedules,
        eq(checkSchedules.id, checkOccurrences.checkScheduleId),
      )
      .where(
        and(
          eq(checkOccurrences.id, scope.occurrenceId),
          eq(checkOccurrences.locationId, scope.locationId),
          isNull(checkSchedules.archivedAt),
        ),
      )
      .limit(1);

    return row ?? null;
  },

  async findRecordForWrite(
    db: DbClient,
    scope: { locationId: string; recordId: string },
  ): Promise<RecordForWrite | null> {
    const [row] = await db
      .select({
        record: checkRecords,
        definition: checkVersions.definition,
        availableAt: checkOccurrences.availableAt,
      })
      .from(checkRecords)
      .innerJoin(
        checkVersions,
        eq(checkVersions.id, checkRecords.checkVersionId),
      )
      .leftJoin(
        checkOccurrences,
        eq(checkOccurrences.id, checkRecords.occurrenceId),
      )
      .where(
        and(
          eq(checkRecords.id, scope.recordId),
          eq(checkRecords.locationId, scope.locationId),
        ),
      )
      .limit(1);

    return row ?? null;
  },

  /** Null when the occurrence already has a record. */
  async insertRecord(
    db: DbClient,
    values: NewCheckRecord,
  ): Promise<CheckRecord | null> {
    const [created] = await db
      .insert(checkRecords)
      .values(values)
      .onConflictDoNothing({ target: checkRecords.occurrenceId })
      .returning();
    return created ?? null;
  },

  /**
   * Replaces the answers and reactivates a voided record; its context never changes.
   * Null when the record is active and was not saved at `seenRecordedAt`.
   */
  async updateRecordAnswers(
    db: DbClient,
    target: { recordId: string } | { occurrenceId: string },
    seenRecordedAt: Temporal.Instant | null,
    values: Pick<
      NewCheckRecord,
      "values" | "result" | "recordedAt" | "recordedByUserId"
    >,
  ): Promise<CheckRecord | null> {
    const undone = isNotNull(checkRecords.voidedAt);

    // Compared inside the UPDATE, so of two simultaneous saves only one matches.
    const [updated] = await db
      .update(checkRecords)
      .set({ ...values, voidedAt: null, voidedByUserId: null })
      .where(
        and(
          "recordId" in target
            ? eq(checkRecords.id, target.recordId)
            : eq(checkRecords.occurrenceId, target.occurrenceId),
          seenRecordedAt === null
            ? undone
            : or(undone, eq(checkRecords.recordedAt, seenRecordedAt)),
        ),
      )
      .returning();

    return updated ?? null;
  },

  async replaceReadings(
    db: DbClient,
    recordId: string,
    readings: NewCheckRecordReading[],
  ): Promise<void> {
    await db
      .delete(checkRecordReadings)
      .where(eq(checkRecordReadings.checkRecordId, recordId));

    if (readings.length > 0) {
      await db.insert(checkRecordReadings).values(readings);
    }
  },

  /** Call inside the record's transaction: a passing record must lose the deviation it had. */
  async replaceDeviation(
    db: DbClient,
    recordId: string,
    deviation: {
      row: NewCheckRecordDeviation;
      answers: Omit<NewCheckRecordDeviationAnswer, "deviationId">[];
    } | null,
  ): Promise<void> {
    await db
      .delete(checkRecordDeviations)
      .where(eq(checkRecordDeviations.checkRecordId, recordId));

    if (!deviation) return;

    const [created] = await db
      .insert(checkRecordDeviations)
      .values(deviation.row)
      .returning({ id: checkRecordDeviations.id });

    if (created && deviation.answers.length > 0) {
      await db.insert(checkRecordDeviationAnswers).values(
        deviation.answers.map((answer) => ({
          ...answer,
          deviationId: created.id,
        })),
      );
    }
  },

  async voidActiveRecord(
    db: DbClient,
    recordId: string,
    values: { voidedAt: Temporal.Instant; voidedByUserId: string },
  ): Promise<CheckRecord | null> {
    const [updated] = await db
      .update(checkRecords)
      .set({
        voidedAt: values.voidedAt,
        voidedByUserId: values.voidedByUserId,
      })
      .where(and(eq(checkRecords.id, recordId), isNull(checkRecords.voidedAt)))
      .returning();

    return updated ?? null;
  },
};
