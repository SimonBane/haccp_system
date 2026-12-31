import { inArray, sql } from "drizzle-orm";
import type { DbClient } from "../../core/db/client.js";
import { checkOccurrences } from "../../core/db/schema/check-occurrences.js";
import { checkRecords } from "../../core/db/schema/check-records.js";

export type CheckOccurrenceRow = typeof checkOccurrences.$inferSelect;
export type NewCheckOccurrenceRow = typeof checkOccurrences.$inferInsert;

export const checkOccurrenceRepository = {
  async findByScheduleIds(
    db: DbClient,
    scheduleIds: string[],
  ): Promise<CheckOccurrenceRow[]> {
    if (scheduleIds.length === 0) return [];

    return db
      .select()
      .from(checkOccurrences)
      .where(inArray(checkOccurrences.checkScheduleId, scheduleIds));
  },

  async findRecordedOccurrenceIds(
    db: DbClient,
    occurrenceIds: string[],
  ): Promise<Set<string>> {
    if (occurrenceIds.length === 0) return new Set();

    const rows = await db
      .select({ occurrenceId: checkRecords.occurrenceId })
      .from(checkRecords)
      .where(inArray(checkRecords.occurrenceId, occurrenceIds));

    return new Set(
      rows.flatMap((row) =>
        row.occurrenceId === null ? [] : [row.occurrenceId],
      ),
    );
  },

  /** Holds the rows until commit, waiting out any record being inserted; returns those still there. */
  async lockByIds(db: DbClient, ids: string[]): Promise<string[]> {
    if (ids.length === 0) return [];

    const rows = await db
      .select({ id: checkOccurrences.id })
      .from(checkOccurrences)
      .where(inArray(checkOccurrences.id, ids))
      .orderBy(checkOccurrences.id)
      .for("update");

    return rows.map((row) => row.id);
  },

  async insertMany(
    db: DbClient,
    rows: NewCheckOccurrenceRow[],
  ): Promise<{ id: string }[]> {
    if (rows.length === 0) return [];

    return db
      .insert(checkOccurrences)
      .values(rows)
      .onConflictDoNothing()
      .returning({ id: checkOccurrences.id });
  },

  /** Rewrites each slot's copied details in one statement, so the row keeps its id. */
  async updateDetails(
    db: DbClient,
    rows: NewCheckOccurrenceRow[],
  ): Promise<void> {
    if (rows.length === 0) return;

    await db
      .insert(checkOccurrences)
      .values(rows)
      .onConflictDoUpdate({
        target: [
          checkOccurrences.checkScheduleId,
          checkOccurrences.targetId,
          checkOccurrences.occurrenceDate,
          checkOccurrences.scheduledTime,
        ],
        set: {
          title: sql`excluded.title`,
          targetName: sql`excluded.target_name`,
          targetAreaId: sql`excluded.target_area_id`,
          targetAreaName: sql`excluded.target_area_name`,
          resolvedLimits: sql`excluded.resolved_limits`,
          availableAt: sql`excluded.available_at`,
          dueAt: sql`excluded.due_at`,
        },
      });
  },

  async deleteByIds(db: DbClient, ids: string[]): Promise<void> {
    if (ids.length === 0) return;

    await db.delete(checkOccurrences).where(inArray(checkOccurrences.id, ids));
  },
};
