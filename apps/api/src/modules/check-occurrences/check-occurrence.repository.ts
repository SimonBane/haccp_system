import { inArray } from "drizzle-orm";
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

  async deleteByIds(db: DbClient, ids: string[]): Promise<void> {
    if (ids.length === 0) return;

    await db.delete(checkOccurrences).where(inArray(checkOccurrences.id, ids));
  },
};
