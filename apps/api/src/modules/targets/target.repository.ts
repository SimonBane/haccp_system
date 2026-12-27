import type { ItemLimits } from "@haccp/shared";
import { and, asc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import type { DbClient } from "../../core/db/client.js";
import { targets } from "../../core/db/schema/targets.js";
import { checkScheduleTargets } from "../../core/db/schema/check-schedule-targets.js";
import { checkSchedules } from "../../core/db/schema/check-schedules.js";
import {
  parentTargets,
  targetLabelColumns,
  withTargetLabel,
  type TargetLabelColumns,
} from "./target-label.js";
import { currentInstant } from "@haccp/shared";

type TargetRow = typeof targets.$inferSelect;

export type TargetWithScheduleCountRow = {
  target: TargetRow;
  scheduleCount: number;
};

export type TargetHierarchyRow = Pick<
  TargetRow,
  "id" | "parentId" | "kind" | "name" | "limits"
>;

function activeScheduleCounts(db: DbClient, locationId: string) {
  return db
    .select({
      targetId: checkScheduleTargets.targetId,
      count: sql<number>`count(*)::int`.as("count"),
    })
    .from(checkScheduleTargets)
    .innerJoin(
      checkSchedules,
      eq(checkSchedules.id, checkScheduleTargets.checkScheduleId),
    )
    .where(
      and(
        eq(checkSchedules.locationId, locationId),
        isNull(checkSchedules.archivedAt),
      ),
    )
    .groupBy(checkScheduleTargets.targetId)
    .as("schedule_counts");
}

export type TargetItemRow = {
  targetId: string;
  targetName: string;
  limits: ItemLimits;
} & TargetLabelColumns;

export const targetRepository = {
  /** Components before the areas holding them: the parent key restricts. */
  async deleteAllAtLocation(db: DbClient, locationId: string): Promise<void> {
    await db
      .delete(targets)
      .where(
        and(eq(targets.locationId, locationId), isNotNull(targets.parentId)),
      );
    await db.delete(targets).where(eq(targets.locationId, locationId));
  },

  /** Every active item at the location, in label order. */
  async findActiveItemsByLocation(
    db: DbClient,
    locationId: string,
  ): Promise<TargetItemRow[]> {
    const rows = await db
      .select({
        targetId: targets.id,
        ...targetLabelColumns,
        limits: targets.limits,
      })
      .from(targets)
      .leftJoin(parentTargets, eq(parentTargets.id, targets.parentId))
      .where(
        and(eq(targets.locationId, locationId), isNull(targets.archivedAt)),
      );

    return rows
      .map(withTargetLabel)
      .sort((a, b) => a.targetLabel.localeCompare(b.targetLabel));
  },

  async findActiveItem(
    db: DbClient,
    locationId: string,
    targetId: string,
  ): Promise<TargetItemRow | null> {
    const [row] = await db
      .select({
        targetId: targets.id,
        ...targetLabelColumns,
        limits: targets.limits,
      })
      .from(targets)
      .leftJoin(parentTargets, eq(parentTargets.id, targets.parentId))
      .where(
        and(
          eq(targets.id, targetId),
          eq(targets.locationId, locationId),
          isNull(targets.archivedAt),
        ),
      )
      .limit(1);

    return row ? withTargetLabel(row) : null;
  },

  async findManyActiveByLocation(
    db: DbClient,
    locationId: string,
  ): Promise<TargetWithScheduleCountRow[]> {
    const counts = activeScheduleCounts(db, locationId);

    return db
      .select({
        target: targets,
        scheduleCount: sql<number>`coalesce(${counts.count}, 0)`.mapWith(
          Number,
        ),
      })
      .from(targets)
      .leftJoin(counts, eq(counts.targetId, targets.id))
      .where(
        and(eq(targets.locationId, locationId), isNull(targets.archivedAt)),
      )
      .orderBy(asc(targets.name));
  },

  async findActiveById(
    db: DbClient,
    locationId: string,
    targetId: string,
  ): Promise<TargetWithScheduleCountRow | null> {
    const counts = activeScheduleCounts(db, locationId);

    const [row] = await db
      .select({
        target: targets,
        scheduleCount: sql<number>`coalesce(${counts.count}, 0)`.mapWith(
          Number,
        ),
      })
      .from(targets)
      .leftJoin(counts, eq(counts.targetId, targets.id))
      .where(
        and(
          eq(targets.id, targetId),
          eq(targets.locationId, locationId),
          isNull(targets.archivedAt),
        ),
      )
      .limit(1);

    return row ?? null;
  },

  async findActiveHierarchyByLocation(
    db: DbClient,
    locationId: string,
  ): Promise<TargetHierarchyRow[]> {
    return db
      .select({
        id: targets.id,
        parentId: targets.parentId,
        kind: targets.kind,
        name: targets.name,
        limits: targets.limits,
      })
      .from(targets)
      .where(
        and(eq(targets.locationId, locationId), isNull(targets.archivedAt)),
      );
  },

  async hasActiveChildren(db: DbClient, targetId: string): Promise<boolean> {
    const [row] = await db
      .select({ id: targets.id })
      .from(targets)
      .where(and(eq(targets.parentId, targetId), isNull(targets.archivedAt)))
      .limit(1);

    return row !== undefined;
  },

  async insert(db: DbClient, data: typeof targets.$inferInsert) {
    const [created] = await db.insert(targets).values(data).returning();
    return created ?? null;
  },

  async insertMany(db: DbClient, rows: (typeof targets.$inferInsert)[]) {
    if (rows.length === 0) return;
    await db.insert(targets).values(rows);
  },

  async updateActive(
    db: DbClient,
    locationId: string,
    targetId: string,
    updates: Partial<typeof targets.$inferInsert>,
  ) {
    const [updated] = await db
      .update(targets)
      .set(updates)
      .where(
        and(
          eq(targets.id, targetId),
          eq(targets.locationId, locationId),
          isNull(targets.archivedAt),
        ),
      )
      .returning({ id: targets.id });

    return updated ?? null;
  },

  async archive(db: DbClient, locationId: string, targetId: string) {
    const [archived] = await db
      .update(targets)
      .set({ archivedAt: currentInstant() })
      .where(
        and(
          eq(targets.id, targetId),
          eq(targets.locationId, locationId),
          isNull(targets.archivedAt),
        ),
      )
      .returning({ id: targets.id });

    return archived ?? null;
  },

  async findActiveScheduleIdsByTargets(
    db: DbClient,
    targetIds: string[],
  ): Promise<string[]> {
    if (targetIds.length === 0) return [];

    const rows = await db
      .selectDistinct({ id: checkSchedules.id })
      .from(checkScheduleTargets)
      .innerJoin(
        checkSchedules,
        eq(checkSchedules.id, checkScheduleTargets.checkScheduleId),
      )
      .where(
        and(
          inArray(checkScheduleTargets.targetId, targetIds),
          isNull(checkSchedules.archivedAt),
        ),
      );

    return rows.map((row) => row.id);
  },

  async deleteScheduleLinks(db: DbClient, targetId: string): Promise<string[]> {
    const rows = await db
      .delete(checkScheduleTargets)
      .where(eq(checkScheduleTargets.targetId, targetId))
      .returning({ id: checkScheduleTargets.checkScheduleId });

    return rows.map((row) => row.id);
  },
};
