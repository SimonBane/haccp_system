import { and, asc, eq, inArray, notInArray } from "drizzle-orm";
import type { DbClient } from "../../core/db/client.js";
import { reminders } from "../../core/db/schema/index.js";

export type CheckReminderRow = { checkId: string; offsetMinutes: number };

export type ReminderCheck = {
  organizationId: string;
  locationId: string;
  checkId: string;
};

export const reminderRepository = {
  async findByCheckIds(
    db: DbClient,
    checkIds: string[],
  ): Promise<CheckReminderRow[]> {
    if (checkIds.length === 0) return [];

    return db
      .select({
        checkId: reminders.checkId,
        offsetMinutes: reminders.offsetMinutes,
      })
      .from(reminders)
      .where(inArray(reminders.checkId, checkIds))
      .orderBy(asc(reminders.offsetMinutes));
  },

  /** Kept rows are not rewritten: a reminder newer than its moment is never sent. */
  async syncForCheck(
    db: DbClient,
    check: ReminderCheck,
    offsets: number[],
  ): Promise<void> {
    const ofCheck = eq(reminders.checkId, check.checkId);
    await db
      .delete(reminders)
      .where(
        offsets.length > 0
          ? and(ofCheck, notInArray(reminders.offsetMinutes, offsets))
          : ofCheck,
      );
    if (offsets.length === 0) return;

    await db
      .insert(reminders)
      .values(offsets.map((offsetMinutes) => ({ ...check, offsetMinutes })))
      .onConflictDoNothing({
        target: [reminders.checkId, reminders.offsetMinutes],
      });
  },
};
