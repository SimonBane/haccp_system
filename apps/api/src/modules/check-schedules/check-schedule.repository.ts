import type { FormDefinition, ItemLimits } from "@haccp/shared";
import { and, asc, desc, eq, inArray, isNull } from "drizzle-orm";
import type { DbClient } from "../../core/db/client.js";
import { checkVersions } from "../../core/db/schema/check-versions.js";
import { checks } from "../../core/db/schema/checks.js";
import { locations } from "../../core/db/schema/locations.js";
import { targets } from "../../core/db/schema/targets.js";
import { checkScheduleTargets } from "../../core/db/schema/check-schedule-targets.js";
import { checkSchedules } from "../../core/db/schema/check-schedules.js";
import {
  parentTargets,
  targetLabelColumns,
  withTargetLabel,
  type TargetAreaColumns,
} from "../targets/target-label.js";
import { currentInstant } from "@haccp/shared";

type CheckScheduleRow = typeof checkSchedules.$inferSelect;

export type CheckScheduleWithCheckRow = {
  schedule: CheckScheduleRow;
  checkName: string;
  checkCategory: string;
};

export type ScheduleTargetRow = {
  checkScheduleId: string;
  targetId: string;
  targetLabel: string;
};

/** Everything reconciliation needs to know about one active schedule. */
export type CheckScheduleSourceRow = {
  id: string;
  locationId: string;
  title: string;
  weekdays: string[];
  scheduledTimes: string[];
  completionOpensBeforeMinutes: number;
  completionDueAfterMinutes: number | null;
  createdAt: Temporal.Instant;
  checkVersionId: string;
  definition: FormDefinition;
  targets: ({
    targetId: string;
    targetName: string;
    limits: ItemLimits;
  } & TargetAreaColumns)[];
};

const withCheckColumns = {
  schedule: checkSchedules,
  checkName: checks.name,
  checkCategory: checks.category,
};

export const checkScheduleRepository = {
  async findManyActiveWithCheckByLocation(
    db: DbClient,
    locationId: string,
  ): Promise<CheckScheduleWithCheckRow[]> {
    return db
      .select(withCheckColumns)
      .from(checkSchedules)
      .innerJoin(checks, eq(checks.id, checkSchedules.checkId))
      .where(
        and(
          eq(checkSchedules.locationId, locationId),
          isNull(checkSchedules.archivedAt),
        ),
      )
      .orderBy(asc(checks.name), asc(checkSchedules.createdAt));
  },

  async findManyActiveWithCheckByCheckAndLocation(
    db: DbClient,
    checkId: string,
    locationId: string,
  ): Promise<CheckScheduleWithCheckRow[]> {
    return db
      .select(withCheckColumns)
      .from(checkSchedules)
      .innerJoin(checks, eq(checks.id, checkSchedules.checkId))
      .where(
        and(
          eq(checkSchedules.checkId, checkId),
          eq(checkSchedules.locationId, locationId),
          isNull(checkSchedules.archivedAt),
        ),
      )
      .orderBy(asc(checkSchedules.createdAt));
  },

  async findActiveVersionsByCheckAndLocation(
    db: DbClient,
    checkId: string,
    locationId: string,
  ): Promise<{ id: string; updatedAt: Temporal.Instant }[]> {
    return db
      .select({ id: checkSchedules.id, updatedAt: checkSchedules.updatedAt })
      .from(checkSchedules)
      .where(
        and(
          eq(checkSchedules.checkId, checkId),
          eq(checkSchedules.locationId, locationId),
          isNull(checkSchedules.archivedAt),
        ),
      );
  },

  async findTargetsByScheduleIds(
    db: DbClient,
    scheduleIds: string[],
  ): Promise<ScheduleTargetRow[]> {
    if (scheduleIds.length === 0) return [];

    const rows = await db
      .select({
        checkScheduleId: checkScheduleTargets.checkScheduleId,
        targetId: targets.id,
        ...targetLabelColumns,
      })
      .from(checkScheduleTargets)
      .innerJoin(targets, eq(targets.id, checkScheduleTargets.targetId))
      .leftJoin(parentTargets, eq(parentTargets.id, targets.parentId))
      .where(inArray(checkScheduleTargets.checkScheduleId, scheduleIds));

    return rows
      .map(withTargetLabel)
      .sort((a, b) => a.targetLabel.localeCompare(b.targetLabel));
  },

  async findActiveTargetIdsAtLocation(
    db: DbClient,
    locationId: string,
    targetIds: string[],
  ): Promise<Set<string>> {
    if (targetIds.length === 0) return new Set();

    const rows = await db
      .select({ id: targets.id })
      .from(targets)
      .where(
        and(
          inArray(targets.id, targetIds),
          eq(targets.locationId, locationId),
          isNull(targets.archivedAt),
        ),
      );

    return new Set(rows.map((row) => row.id));
  },

  async insert(db: DbClient, data: typeof checkSchedules.$inferInsert) {
    const [created] = await db.insert(checkSchedules).values(data).returning();
    return created ?? null;
  },

  async updateActiveByIdAndLocation(
    db: DbClient,
    locationId: string,
    checkScheduleId: string,
    updates: Partial<typeof checkSchedules.$inferInsert>,
  ) {
    const [updated] = await db
      .update(checkSchedules)
      .set(updates)
      .where(
        and(
          eq(checkSchedules.id, checkScheduleId),
          eq(checkSchedules.locationId, locationId),
          isNull(checkSchedules.archivedAt),
        ),
      )
      .returning();

    return updated ?? null;
  },

  async replaceTargets(
    db: DbClient,
    checkScheduleId: string,
    locationId: string,
    targetIds: string[],
  ): Promise<void> {
    await db
      .delete(checkScheduleTargets)
      .where(eq(checkScheduleTargets.checkScheduleId, checkScheduleId));

    if (targetIds.length === 0) return;

    await db.insert(checkScheduleTargets).values(
      targetIds.map((targetId) => ({
        checkScheduleId,
        locationId,
        targetId,
      })),
    );
  },

  async archiveManyByIdsAndLocation(
    db: DbClient,
    locationId: string,
    checkScheduleIds: string[],
  ): Promise<string[]> {
    if (checkScheduleIds.length === 0) return [];

    const rows = await db
      .update(checkSchedules)
      .set({ archivedAt: currentInstant() })
      .where(
        and(
          inArray(checkSchedules.id, checkScheduleIds),
          eq(checkSchedules.locationId, locationId),
          isNull(checkSchedules.archivedAt),
        ),
      )
      .returning({ id: checkSchedules.id });

    return rows.map((row) => row.id);
  },

  /** Archived schedules and archived targets resolve to nothing, so reconciliation retires their future slots. */
  async findActiveSourcesByIds(
    db: DbClient,
    scheduleIds: string[],
  ): Promise<CheckScheduleSourceRow[]> {
    if (scheduleIds.length === 0) return [];

    const schedules = await db
      .select({ schedule: checkSchedules, checkName: checks.name })
      .from(checkSchedules)
      .innerJoin(checks, eq(checks.id, checkSchedules.checkId))
      .where(
        and(
          inArray(checkSchedules.id, scheduleIds),
          isNull(checkSchedules.archivedAt),
        ),
      );

    if (schedules.length === 0) return [];

    const checkIds = [
      ...new Set(schedules.map(({ schedule }) => schedule.checkId)),
    ];

    const [latestVersions, links] = await Promise.all([
      db
        .selectDistinctOn([checkVersions.checkId], {
          checkId: checkVersions.checkId,
          id: checkVersions.id,
          definition: checkVersions.definition,
        })
        .from(checkVersions)
        .where(inArray(checkVersions.checkId, checkIds))
        .orderBy(checkVersions.checkId, desc(checkVersions.version)),
      db
        .select({
          checkScheduleId: checkScheduleTargets.checkScheduleId,
          targetId: targets.id,
          ...targetLabelColumns,
          limits: targets.limits,
        })
        .from(checkScheduleTargets)
        .innerJoin(targets, eq(targets.id, checkScheduleTargets.targetId))
        .leftJoin(parentTargets, eq(parentTargets.id, targets.parentId))
        .where(
          and(
            inArray(
              checkScheduleTargets.checkScheduleId,
              schedules.map(({ schedule }) => schedule.id),
            ),
            isNull(targets.archivedAt),
          ),
        ),
    ]);

    const versionByCheck = new Map(
      latestVersions.map((version) => [version.checkId, version]),
    );
    const linksBySchedule = new Map<
      string,
      CheckScheduleSourceRow["targets"]
    >();
    for (const link of links.map(withTargetLabel)) {
      const list = linksBySchedule.get(link.checkScheduleId) ?? [];
      list.push({
        targetId: link.targetId,
        targetName: link.targetName,
        targetAreaId: link.targetAreaId,
        targetAreaName: link.targetAreaName,
        limits: link.limits,
      });
      linksBySchedule.set(link.checkScheduleId, list);
    }

    return schedules.flatMap(({ schedule, checkName }) => {
      const version = versionByCheck.get(schedule.checkId);
      if (!version) return [];

      return [
        {
          id: schedule.id,
          locationId: schedule.locationId,
          title: checkName,
          weekdays: schedule.weekdays,
          scheduledTimes: schedule.scheduledTimes,
          completionOpensBeforeMinutes: schedule.completionOpensBeforeMinutes,
          completionDueAfterMinutes: schedule.completionDueAfterMinutes,
          createdAt: schedule.createdAt,
          checkVersionId: version.id,
          definition: version.definition,
          targets: linksBySchedule.get(schedule.id) ?? [],
        },
      ];
    });
  },

  async findActiveIdsByOrganization(
    db: DbClient,
    organizationId: string,
  ): Promise<string[]> {
    const rows = await db
      .select({ id: checkSchedules.id })
      .from(checkSchedules)
      .innerJoin(locations, eq(checkSchedules.locationId, locations.id))
      .where(
        and(
          eq(locations.organizationId, organizationId),
          isNull(checkSchedules.archivedAt),
        ),
      );

    return rows.map((row) => row.id);
  },
};
