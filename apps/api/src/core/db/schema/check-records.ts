import type { RecordValues, ResolvedLimits } from "@haccp/shared";
import { sql } from "drizzle-orm";
import {
  check,
  date,
  foreignKey,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { checkVersions } from "./check-versions.js";
import { locations } from "./locations.js";
import { targets } from "./targets.js";
import { checkOccurrences } from "./check-occurrences.js";
import { checkSchedules } from "./check-schedules.js";
import { isTimeOfDay } from "./time-of-day.js";
import { users } from "./users.js";

/** A record carries its own context; a scheduled check sets the schedule and occurrence, an on-demand entry neither. */
export const checkRecords = pgTable(
  "check_records",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    locationId: uuid("location_id").notNull(),
    checkScheduleId: uuid("check_schedule_id"),
    occurrenceId: uuid("occurrence_id"),
    title: text("title").notNull(),
    checkVersionId: uuid("check_version_id").notNull(),
    targetId: uuid("target_id"),
    targetName: text("target_name"),
    targetAreaId: uuid("target_area_id"),
    targetAreaName: text("target_area_name"),
    resolvedLimits: jsonb("resolved_limits")
      .$type<ResolvedLimits>()
      .notNull()
      .default({}),
    entryDate: date("entry_date").notNull(),
    entryTime: text("entry_time").notNull(),
    values: jsonb("values").$type<RecordValues>().notNull(),
    result: text("result").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    createdByUserId: uuid("created_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    recordedAt: timestamp("recorded_at", { withTimezone: true }).notNull(),
    recordedByUserId: uuid("recorded_by_user_id")
      .notNull()
      .references(() => users.id, { onDelete: "restrict" }),
    voidedAt: timestamp("voided_at", { withTimezone: true }),
    voidedByUserId: uuid("voided_by_user_id").references(() => users.id, {
      onDelete: "restrict",
    }),
  },
  (table) => [
    uniqueIndex("check_records_occurrence_id_unique").on(table.occurrenceId),
    unique("check_records_id_location_id_unique").on(
      table.id,
      table.locationId,
    ),
    index("check_records_location_entry_idx").on(
      table.locationId,
      table.entryDate,
      table.entryTime,
      table.id,
    ),
    foreignKey({
      name: "check_records_location_fk",
      columns: [table.locationId],
      foreignColumns: [locations.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "check_records_check_version_location_fk",
      columns: [table.checkVersionId, table.locationId],
      foreignColumns: [checkVersions.id, checkVersions.locationId],
    }).onDelete("restrict"),
    // Composite keys pin the schedule, occurrence and target to the record's location.
    foreignKey({
      name: "check_records_schedule_location_fk",
      columns: [table.checkScheduleId, table.locationId],
      foreignColumns: [checkSchedules.id, checkSchedules.locationId],
    }).onDelete("restrict"),
    foreignKey({
      name: "check_records_occurrence_location_fk",
      columns: [table.occurrenceId, table.locationId],
      foreignColumns: [checkOccurrences.id, checkOccurrences.locationId],
    }).onDelete("restrict"),
    foreignKey({
      name: "check_records_target_location_fk",
      columns: [table.targetId, table.locationId],
      foreignColumns: [targets.id, targets.locationId],
    }).onDelete("restrict"),
    foreignKey({
      name: "check_records_target_area_location_fk",
      columns: [table.targetAreaId, table.locationId],
      foreignColumns: [targets.id, targets.locationId],
    }).onDelete("restrict"),
    check(
      "check_records_schedule_with_occurrence",
      sql`(${table.occurrenceId} IS NULL) = (${table.checkScheduleId} IS NULL)`,
    ),
    check(
      "check_records_voided_with_actor",
      sql`(${table.voidedAt} IS NULL) = (${table.voidedByUserId} IS NULL)`,
    ),
    check("check_records_entry_time_valid", isTimeOfDay(table.entryTime)),
    check(
      "check_records_result_valid",
      sql`${table.result} IN ('pass', 'fail', 'not_evaluated')`,
    ),
  ],
).enableRLS();

export type CheckRecord = typeof checkRecords.$inferSelect;
export type NewCheckRecord = typeof checkRecords.$inferInsert;
