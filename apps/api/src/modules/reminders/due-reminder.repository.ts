import { instantToIso } from "@haccp/shared";
import {
  and,
  between,
  eq,
  gt,
  gte,
  isNotNull,
  isNull,
  lte,
  or,
  sql,
} from "drizzle-orm";
import type { DbClient } from "../../core/db/client.js";
import {
  checkOccurrences,
  checkRecords,
  checks,
  checkSchedules,
  organizations,
  reminders,
} from "../../core/db/schema/index.js";

export type DueReminderRow = {
  organizationId: string;
  locationId: string;
  occurrenceDate: string;
  scheduledTime: string;
  offsetMinutes: number;
  checkName: string;
};

export const dueReminderRepository = {
  /** Of the organizations that have reminders. */
  async findTimeZones(db: DbClient): Promise<string[]> {
    const rows = await db
      .selectDistinct({ timeZone: organizations.timezone })
      .from(reminders)
      .innerJoin(organizations, eq(organizations.id, reminders.organizationId))
      .where(isNull(organizations.deletedAt));
    return rows.map((row) => row.timeZone);
  },

  /** One row per check and time with something left to do, whose moment is in the range. */
  async findDue(
    db: DbClient,
    {
      timeZone,
      after,
      until,
    }: { timeZone: string; after: Temporal.Instant; until: Temporal.Instant },
  ): Promise<DueReminderRow[]> {
    const { occurrenceDate, scheduledTime } = checkOccurrences;
    const moment = sql`((${occurrenceDate} + ${scheduledTime}::time) at time zone ${timeZone}) + make_interval(mins => ${reminders.offsetMinutes})`;
    const from = sql`${instantToIso(after)}::timestamptz`;
    const to = sql`${instantToIso(until)}::timestamptz`;
    const today = sql`${instantToIso(until).slice(0, 10)}::date`;

    return db
      .selectDistinct({
        organizationId: reminders.organizationId,
        locationId: reminders.locationId,
        occurrenceDate,
        scheduledTime,
        offsetMinutes: reminders.offsetMinutes,
        checkName: checks.name,
      })
      .from(reminders)
      .innerJoin(organizations, eq(organizations.id, reminders.organizationId))
      .innerJoin(checks, eq(checks.id, reminders.checkId))
      .innerJoin(checkSchedules, eq(checkSchedules.checkId, checks.id))
      .innerJoin(
        checkOccurrences,
        eq(checkOccurrences.checkScheduleId, checkSchedules.id),
      )
      .leftJoin(
        checkRecords,
        eq(checkRecords.occurrenceId, checkOccurrences.id),
      )
      .where(
        and(
          eq(organizations.timezone, timeZone),
          isNull(organizations.deletedAt),
          isNull(checks.archivedAt),
          isNull(checkSchedules.archivedAt),
          // An opened occurrence outlives a change to its schedule.
          sql`${scheduledTime} = any(${checkSchedules.scheduledTimes})`,
          sql`to_char(${occurrenceDate}, 'FMday') = any(${checkSchedules.weekdays})`,
          or(isNull(checkRecords.id), isNotNull(checkRecords.voidedAt)),
          // Fewer rows to compute; two days cover the widest offset in any time zone.
          between(occurrenceDate, sql`${today} - 2`, sql`${today} + 2`),
          gt(moment, from),
          lte(moment, to),
          gte(moment, reminders.createdAt),
        ),
      );
  },
};
