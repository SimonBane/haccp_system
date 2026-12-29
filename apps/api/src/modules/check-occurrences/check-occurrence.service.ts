import {
  calendarDateRange,
  computeAvailableAt,
  computeDueAt,
  getWeekdayFromDate,
  isValidTimeZone,
  resolveLimits,
  sortScheduledTimes,
  startOfLocalDay,
  wallClockToInstant,
  zonedDateString,
  type ResolvedLimits,
  currentInstant,
  isAfter,
  isBefore,
} from "@haccp/shared";
import type { Db, DbClient } from "../../core/db/client.js";
import { InternalError } from "../../core/errors/app-errors.js";
import { logger } from "../../lib/logger.js";
import { locationRepository } from "../locations/location.repository.js";
import { organizationRepository } from "../organizations/organization.repository.js";
import {
  checkScheduleRepository,
  type CheckScheduleSourceRow,
} from "../check-schedules/check-schedule.repository.js";
import {
  checkOccurrenceRepository,
  type NewCheckOccurrenceRow,
  type CheckOccurrenceRow,
} from "./check-occurrence.repository.js";

const MATERIALIZATION_WINDOW_DAYS = 14;

export type ReconcileSummary = {
  processed: number;
  created: number;
  updated: number;
  replaced: number;
  deleted: number;
};

type DesiredOccurrence = {
  checkScheduleId: string;
  locationId: string;
  occurrenceDate: string;
  scheduledTime: string;
  availableAt: Temporal.Instant;
  dueAt: Temporal.Instant | null;
  title: string;
  checkVersionId: string;
  targetId: string | null;
  targetName: string | null;
  targetAreaId: string | null;
  targetAreaName: string | null;
  resolvedLimits: ResolvedLimits;
};

function desiredKey(
  checkScheduleId: string,
  targetId: string | null,
  date: string,
  time: string,
): string {
  return `${checkScheduleId}|${targetId ?? ""}|${date}|${time}`;
}

function existingKey(row: CheckOccurrenceRow): string {
  return desiredKey(
    row.checkScheduleId,
    row.targetId,
    row.occurrenceDate,
    row.scheduledTime,
  );
}

/** jsonb returns keys in its own order, so limits are compared on a key-sorted encoding. */
function limitsKey(limits: ResolvedLimits): string {
  return JSON.stringify(
    Object.keys(limits)
      .sort()
      .map((fieldId) => [fieldId, limits[fieldId].min, limits[fieldId].max]),
  );
}

/** A schedule with no targets still gets one occurrence per slot, about nothing in particular. */
function slotsFor(
  source: CheckScheduleSourceRow,
): Pick<
  DesiredOccurrence,
  | "targetId"
  | "targetName"
  | "targetAreaId"
  | "targetAreaName"
  | "resolvedLimits"
>[] {
  if (source.targets.length === 0) {
    return [
      {
        targetId: null,
        targetName: null,
        targetAreaId: null,
        targetAreaName: null,
        resolvedLimits: resolveLimits(source.definition, null),
      },
    ];
  }

  return source.targets.map((target) => ({
    targetId: target.targetId,
    targetName: target.targetName,
    targetAreaId: target.targetAreaId,
    targetAreaName: target.targetAreaName,
    resolvedLimits: resolveLimits(source.definition, target.limits),
  }));
}

function buildDesiredOccurrences(
  sources: CheckScheduleSourceRow[],
  dates: string[],
  timeZone: string,
): Map<string, DesiredOccurrence> {
  const desired = new Map<string, DesiredOccurrence>();

  for (const source of sources) {
    const times = sortScheduledTimes(source.scheduledTimes);
    const slots = slotsFor(source);

    for (const date of dates) {
      const weekday = getWeekdayFromDate(date);
      if (!source.weekdays.includes(weekday)) continue;

      const dayStart = startOfLocalDay(date, timeZone);

      for (const time of times) {
        const scheduledInstant = wallClockToInstant(date, time, timeZone);

        if (isBefore(scheduledInstant, source.createdAt)) continue;

        const availableAt = computeAvailableAt({
          scheduledInstant,
          startOfLocalDay: dayStart,
          completionOpensBeforeMinutes: source.completionOpensBeforeMinutes,
        });
        const dueAt = computeDueAt({
          scheduledInstant,
          completionDueAfterMinutes: source.completionDueAfterMinutes,
        });

        for (const slot of slots) {
          desired.set(desiredKey(source.id, slot.targetId, date, time), {
            checkScheduleId: source.id,
            locationId: source.locationId,
            occurrenceDate: date,
            scheduledTime: time,
            availableAt,
            dueAt,
            title: source.title,
            checkVersionId: source.checkVersionId,
            targetId: slot.targetId,
            targetName: slot.targetName,
            targetAreaId: slot.targetAreaId,
            targetAreaName: slot.targetAreaName,
            resolvedLimits: slot.resolvedLimits,
          });
        }
      }
    }
  }

  return desired;
}

function matchesDesired(
  existingRow: CheckOccurrenceRow,
  desiredRow: DesiredOccurrence,
): boolean {
  return (
    existingRow.title === desiredRow.title &&
    existingRow.checkVersionId === desiredRow.checkVersionId &&
    existingRow.targetName === desiredRow.targetName &&
    existingRow.targetAreaId === desiredRow.targetAreaId &&
    existingRow.targetAreaName === desiredRow.targetAreaName &&
    limitsKey(existingRow.resolvedLimits) ===
      limitsKey(desiredRow.resolvedLimits) &&
    existingRow.availableAt.epochMilliseconds ===
      desiredRow.availableAt.epochMilliseconds &&
    (existingRow.dueAt?.epochMilliseconds ?? null) ===
      (desiredRow.dueAt?.epochMilliseconds ?? null)
  );
}

function toInsertRow(row: DesiredOccurrence): NewCheckOccurrenceRow {
  return {
    checkScheduleId: row.checkScheduleId,
    locationId: row.locationId,
    occurrenceDate: row.occurrenceDate,
    scheduledTime: row.scheduledTime,
    availableAt: row.availableAt,
    dueAt: row.dueAt,
    title: row.title,
    checkVersionId: row.checkVersionId,
    targetId: row.targetId,
    targetName: row.targetName,
    targetAreaId: row.targetAreaId,
    targetAreaName: row.targetAreaName,
    resolvedLimits: row.resolvedLimits,
  };
}

/**
 * Rewrites the rows that are still unrecorded, keyed by id, and counts them. Unlike a delete,
 * an update isn't stopped by a record's foreign key, so lock first and only then look again.
 */
async function updateUnrecorded(
  db: DbClient,
  updates: Map<string, DesiredOccurrence>,
): Promise<number> {
  if (updates.size === 0) return 0;

  const lockedIds = await checkOccurrenceRepository.lockByIds(db, [
    ...updates.keys(),
  ]);
  const recordedIds = await checkOccurrenceRepository.findRecordedOccurrenceIds(
    db,
    lockedIds,
  );
  const rows = lockedIds
    .filter((id) => !recordedIds.has(id))
    .map((id) => toInsertRow(updates.get(id)!));

  await checkOccurrenceRepository.updateDetails(db, rows);
  return rows.length;
}

/**
 * The reconciliation engine. Callable directly so future coordination (chunking,
 * leases, queues) can wrap it without changing occurrence identity.
 *
 * Must run inside a transaction: callers either pass an already-open `tx` (a
 * configuration write reconciling in the same transaction as its write) or open
 * one themselves (the daily job, per organization).
 */
async function reconcileScheduleIds(
  db: DbClient,
  params: { scheduleIds: string[]; timeZone: string },
): Promise<ReconcileSummary> {
  const { scheduleIds, timeZone } = params;

  if (scheduleIds.length === 0) {
    return { processed: 0, created: 0, updated: 0, replaced: 0, deleted: 0 };
  }

  if (!isValidTimeZone(timeZone)) {
    throw new InternalError("Organization timezone configuration is invalid");
  }

  const now = currentInstant();
  const currentLocalDate = zonedDateString(now, timeZone);
  const dates = calendarDateRange(
    currentLocalDate,
    MATERIALIZATION_WINDOW_DAYS,
  );

  const [sources, existing] = await Promise.all([
    checkScheduleRepository.findActiveSourcesByIds(db, scheduleIds),
    checkOccurrenceRepository.findByScheduleIds(db, scheduleIds),
  ]);

  const desired = buildDesiredOccurrences(sources, dates, timeZone);

  const recordedOccurrenceIds =
    await checkOccurrenceRepository.findRecordedOccurrenceIds(
      db,
      existing.map((row) => row.id),
    );

  const toDeleteIds: string[] = [];
  const newInserts: DesiredOccurrence[] = [];
  const detailUpdates = new Map<string, DesiredOccurrence>();
  const replaceInserts: DesiredOccurrence[] = [];

  for (const existingRow of existing) {
    const key = existingKey(existingRow);
    const isRecorded = recordedOccurrenceIds.has(existingRow.id);
    const desiredRow = desired.get(key);

    if (!desiredRow) {
      // No longer desired: the slot changed, or the schedule was archived. An occurrence
      // that already opened (or holds a record, voided or not) is history now — it must
      // survive even after dropping out of the desired set — so only delete one that was
      // never opened and never recorded.
      if (isRecorded || !isAfter(existingRow.availableAt, now)) {
        continue;
      }
      toDeleteIds.push(existingRow.id);
      continue;
    }

    if (isRecorded) {
      // A record (voided or not) locks the occurrence in permanently — never changed.
      desired.delete(key);
      continue;
    }

    if (!matchesDesired(existingRow, desiredRow)) {
      // Only a new version replaces the row: somebody may have it open, and saves by its id.
      if (existingRow.checkVersionId === desiredRow.checkVersionId) {
        detailUpdates.set(existingRow.id, desiredRow);
      } else {
        toDeleteIds.push(existingRow.id);
        replaceInserts.push(desiredRow);
      }
    }

    desired.delete(key);
  }

  for (const desiredRow of desired.values()) {
    newInserts.push(desiredRow);
  }

  if (toDeleteIds.length > 0) {
    await checkOccurrenceRepository.deleteByIds(db, toDeleteIds);
  }

  const updated = await updateUnrecorded(db, detailUpdates);

  const toInsert = [...replaceInserts, ...newInserts];
  if (toInsert.length > 0) {
    await checkOccurrenceRepository.insertMany(db, toInsert.map(toInsertRow));
  }

  return {
    processed: sources.length,
    created: newInserts.length,
    updated,
    replaced: replaceInserts.length,
    deleted: toDeleteIds.length - replaceInserts.length,
  };
}

export const checkOccurrenceService = {
  reconcileScheduleIds,

  async reconcileSchedule(
    db: DbClient,
    locationId: string,
    checkScheduleId: string,
  ): Promise<ReconcileSummary> {
    const org = await locationRepository.findOrganizationContextByLocationId(
      db,
      locationId,
    );

    if (!org) {
      throw new InternalError(
        "Location has no organization for occurrence reconciliation",
      );
    }

    return reconcileScheduleIds(db, {
      scheduleIds: [checkScheduleId],
      timeZone: org.timeZone,
    });
  },

  /** For a change outside a schedule (a renamed or archived target) that alters what its occurrences copy. */
  async reconcileSchedulesAtLocation(
    db: DbClient,
    locationId: string,
    scheduleIds: string[],
  ): Promise<ReconcileSummary> {
    if (scheduleIds.length === 0) {
      return { processed: 0, created: 0, updated: 0, replaced: 0, deleted: 0 };
    }

    const org = await locationRepository.findOrganizationContextByLocationId(
      db,
      locationId,
    );

    if (!org) {
      throw new InternalError(
        "Location has no organization for occurrence reconciliation",
      );
    }

    return reconcileScheduleIds(db, { scheduleIds, timeZone: org.timeZone });
  },

  async reconcileOrganization(
    db: DbClient,
    organizationId: string,
    timeZone: string,
  ): Promise<ReconcileSummary> {
    const scheduleIds =
      await checkScheduleRepository.findActiveIdsByOrganization(
        db,
        organizationId,
      );

    return reconcileScheduleIds(db, { scheduleIds, timeZone });
  },

  async reconcileAllOrganizations(
    db: Db,
  ): Promise<ReconcileSummary & { organizations: number }> {
    const orgs = await organizationRepository.findAllActive(db);

    const totals = {
      organizations: orgs.length,
      processed: 0,
      created: 0,
      updated: 0,
      replaced: 0,
      deleted: 0,
    };

    for (const org of orgs) {
      try {
        const summary = await db.transaction((tx) =>
          checkOccurrenceService.reconcileOrganization(
            tx,
            org.id,
            org.timeZone,
          ),
        );

        totals.processed += summary.processed;
        totals.created += summary.created;
        totals.updated += summary.updated;
        totals.replaced += summary.replaced;
        totals.deleted += summary.deleted;
      } catch (error) {
        logger.error(
          { err: error, organizationId: org.id },
          "Check occurrence reconciliation failed for organization",
        );
      }
    }

    return totals;
  },
};
