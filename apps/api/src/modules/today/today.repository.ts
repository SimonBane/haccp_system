import type {
  CorrectiveAnswer,
  RecordValues,
  ResolvedLimits,
} from "@haccp/shared";
import { and, asc, eq, isNotNull, isNull, or, sql } from "drizzle-orm";
import type { Db } from "../../core/db/client.js";
import { checkOccurrences } from "../../core/db/schema/check-occurrences.js";
import {
  checkRecordDeviationAnswers,
  checkRecordDeviations,
} from "../../core/db/schema/check-record-deviations.js";
import { checkRecords } from "../../core/db/schema/check-records.js";
import { checkSchedules } from "../../core/db/schema/check-schedules.js";
import { targets } from "../../core/db/schema/targets.js";
import { users } from "../../core/db/schema/users.js";
import { parentTargets } from "../targets/target-label.js";

type TargetLabelRow = {
  targetId: string | null;
  targetKind: string | null;
  /** Live, unlike the snapshot `targetName`, so the room heading follows a rename. */
  targetLiveName: string | null;
  targetParentId: string | null;
  targetParentName: string | null;
};

type DeviationRow = {
  deviationId: string | null;
  correctiveNote: string | null;
  correctiveAnswers: CorrectiveAnswer[] | null;
};

const deviationColumns = {
  deviationId: checkRecordDeviations.id,
  correctiveNote: checkRecordDeviations.note,
  correctiveAnswers: sql<CorrectiveAnswer[] | null>`(
    select jsonb_agg(
      jsonb_build_object('id', ${checkRecordDeviationAnswers.answerId}, 'label', ${checkRecordDeviationAnswers.label})
      order by ${checkRecordDeviationAnswers.position}
    )
    from ${checkRecordDeviationAnswers}
    where ${checkRecordDeviationAnswers.deviationId} = ${checkRecordDeviations.id}
  )`,
};

export type OccurrenceWithRecordRow = TargetLabelRow & {
  occurrenceId: string;
  recordId: string | null;
  checkScheduleId: string;
  title: string;
  checkVersionId: string;
  targetName: string | null;
  resolvedLimits: ResolvedLimits;
  scheduledTime: string;
  occurrenceDate: string;
  availableAt: Temporal.Instant;
  dueAt: Temporal.Instant | null;
  recordedAt: Temporal.Instant | null;
  recordedByUserId: string | null;
  recordedByFirstName: string | null;
  recordedByLastName: string | null;
  voidedAt: Temporal.Instant | null;
  result: string | null;
  values: RecordValues | null;
} & DeviationRow;

export type OnDemandEntryRow = TargetLabelRow & {
  recordId: string;
  title: string;
  checkVersionId: string;
  targetName: string | null;
  resolvedLimits: ResolvedLimits;
  entryDate: string;
  entryTime: string;
  createdAt: Temporal.Instant;
  recordedAt: Temporal.Instant;
  recordedByUserId: string;
  recordedByFirstName: string | null;
  recordedByLastName: string | null;
  result: string;
  values: RecordValues;
} & DeviationRow;

export const todayRepository = {
  async findOccurrencesWithRecords(
    db: Db,
    locationId: string,
    date: string,
  ): Promise<OccurrenceWithRecordRow[]> {
    return db
      .select({
        occurrenceId: checkOccurrences.id,
        checkScheduleId: checkOccurrences.checkScheduleId,
        title: checkOccurrences.title,
        checkVersionId: checkOccurrences.checkVersionId,
        targetId: checkOccurrences.targetId,
        targetName: checkOccurrences.targetName,
        targetKind: targets.kind,
        targetLiveName: targets.name,
        targetParentId: targets.parentId,
        targetParentName: parentTargets.name,
        resolvedLimits: checkOccurrences.resolvedLimits,
        scheduledTime: checkOccurrences.scheduledTime,
        occurrenceDate: checkOccurrences.occurrenceDate,
        availableAt: checkOccurrences.availableAt,
        dueAt: checkOccurrences.dueAt,
        recordId: checkRecords.id,
        recordedAt: checkRecords.recordedAt,
        recordedByUserId: checkRecords.recordedByUserId,
        recordedByFirstName: users.firstName,
        recordedByLastName: users.lastName,
        voidedAt: checkRecords.voidedAt,
        result: checkRecords.result,
        values: checkRecords.values,
        ...deviationColumns,
      })
      .from(checkOccurrences)
      .innerJoin(
        checkSchedules,
        eq(checkSchedules.id, checkOccurrences.checkScheduleId),
      )
      .leftJoin(targets, eq(targets.id, checkOccurrences.targetId))
      .leftJoin(parentTargets, eq(parentTargets.id, targets.parentId))
      .leftJoin(
        checkRecords,
        eq(checkRecords.occurrenceId, checkOccurrences.id),
      )
      .leftJoin(users, eq(checkRecords.recordedByUserId, users.id))
      .leftJoin(
        checkRecordDeviations,
        eq(checkRecordDeviations.checkRecordId, checkRecords.id),
      )
      .where(
        and(
          eq(checkOccurrences.locationId, locationId),
          eq(checkOccurrences.occurrenceDate, date),
          // A stopped schedule's row stays only as what was done; nothing is left to do on it.
          or(
            isNull(checkSchedules.archivedAt),
            and(isNotNull(checkRecords.id), isNull(checkRecords.voidedAt)),
          ),
        ),
      );
  },

  /** Active entries only: an undone on-demand entry has nothing left to show on Today. */
  async findOnDemandEntries(
    db: Db,
    locationId: string,
    date: string,
  ): Promise<OnDemandEntryRow[]> {
    return db
      .select({
        recordId: checkRecords.id,
        title: checkRecords.title,
        checkVersionId: checkRecords.checkVersionId,
        targetId: checkRecords.targetId,
        targetName: checkRecords.targetName,
        targetKind: targets.kind,
        targetLiveName: targets.name,
        targetParentId: targets.parentId,
        targetParentName: parentTargets.name,
        resolvedLimits: checkRecords.resolvedLimits,
        entryDate: checkRecords.entryDate,
        entryTime: checkRecords.entryTime,
        createdAt: checkRecords.createdAt,
        recordedAt: checkRecords.recordedAt,
        recordedByUserId: checkRecords.recordedByUserId,
        recordedByFirstName: users.firstName,
        recordedByLastName: users.lastName,
        result: checkRecords.result,
        values: checkRecords.values,
        ...deviationColumns,
      })
      .from(checkRecords)
      .leftJoin(targets, eq(targets.id, checkRecords.targetId))
      .leftJoin(parentTargets, eq(parentTargets.id, targets.parentId))
      .leftJoin(users, eq(checkRecords.recordedByUserId, users.id))
      .leftJoin(
        checkRecordDeviations,
        eq(checkRecordDeviations.checkRecordId, checkRecords.id),
      )
      .where(
        and(
          eq(checkRecords.locationId, locationId),
          eq(checkRecords.entryDate, date),
          isNull(checkRecords.occurrenceId),
          isNull(checkRecords.voidedAt),
        ),
      )
      .orderBy(
        asc(checkRecords.entryTime),
        asc(checkRecords.createdAt),
        asc(checkRecords.id),
      );
  },
};
