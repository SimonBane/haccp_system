import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { checks } from "./checks.js";
import { locations } from "./locations.js";
import { isTimeOfDayList } from "./time-of-day.js";

export const checkSchedules = pgTable(
  "check_schedules",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    locationId: uuid("location_id").notNull(),
    checkId: uuid("check_id").notNull(),
    weekdays: text("weekdays").array().notNull(),
    scheduledTimes: text("scheduled_times").array().notNull(),
    completionOpensBeforeMinutes: integer("completion_opens_before_minutes")
      .notNull()
      .default(1440),
    completionDueAfterMinutes: integer("completion_due_after_minutes").default(
      0,
    ),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .notNull()
      .$onUpdate(() => new Date()),
  },
  (table) => [
    index("check_schedules_location_id_idx").on(table.locationId),
    index("check_schedules_check_id_idx").on(table.checkId),
    foreignKey({
      name: "check_schedules_location_fk",
      columns: [table.locationId],
      foreignColumns: [locations.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "check_schedules_check_location_fk",
      columns: [table.checkId, table.locationId],
      foreignColumns: [checks.id, checks.locationId],
    }).onDelete("restrict"),
    unique("check_schedules_id_location_id_unique").on(
      table.id,
      table.locationId,
    ),
    // Same values as checkScheduleWeekdaySchema in @haccp/shared.
    check(
      "check_schedules_weekdays_valid",
      sql`cardinality(${table.weekdays}) > 0 AND ${table.weekdays} <@ ARRAY['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']::text[]`,
    ),
    check(
      "check_schedules_scheduled_times_valid",
      isTimeOfDayList(table.scheduledTimes),
    ),
    check(
      "check_schedules_completion_opens_before_range",
      sql`${table.completionOpensBeforeMinutes} >= 0 AND ${table.completionOpensBeforeMinutes} <= 1440`,
    ),
    check(
      "check_schedules_completion_due_after_range",
      sql`${table.completionDueAfterMinutes} IS NULL OR (${table.completionDueAfterMinutes} >= 0 AND ${table.completionDueAfterMinutes} <= 1440)`,
    ),
  ],
).enableRLS();

export type CheckSchedule = typeof checkSchedules.$inferSelect;
export type NewCheckSchedule = typeof checkSchedules.$inferInsert;
