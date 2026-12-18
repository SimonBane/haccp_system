import type { ResolvedLimits } from "@haccp/shared";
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
  uuid,
} from "drizzle-orm/pg-core";
import { checkVersions } from "./check-versions.js";
import { locations } from "./locations.js";
import { targets } from "./targets.js";
import { checkSchedules } from "./check-schedules.js";
import { isTimeOfDay } from "./time-of-day.js";

export const checkOccurrences = pgTable(
  "check_occurrences",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    locationId: uuid("location_id").notNull(),
    checkScheduleId: uuid("check_schedule_id").notNull(),
    occurrenceDate: date("occurrence_date").notNull(),
    scheduledTime: text("scheduled_time").notNull(),
    availableAt: timestamp("available_at", { withTimezone: true }).notNull(),
    dueAt: timestamp("due_at", { withTimezone: true }),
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
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    // NULLS NOT DISTINCT keeps one untargeted occurrence per slot; also covers checkScheduleId-only lookups.
    unique("check_occurrences_schedule_target_date_time_unique")
      .on(
        table.checkScheduleId,
        table.targetId,
        table.occurrenceDate,
        table.scheduledTime,
      )
      .nullsNotDistinct(),
    unique("check_occurrences_id_location_id_unique").on(
      table.id,
      table.locationId,
    ),
    index("check_occurrences_location_date_time_id_idx").on(
      table.locationId,
      table.occurrenceDate,
      table.scheduledTime,
      table.id,
    ),
    foreignKey({
      name: "check_occurrences_location_fk",
      columns: [table.locationId],
      foreignColumns: [locations.id],
    }).onDelete("restrict"),
    foreignKey({
      name: "check_occurrences_check_version_location_fk",
      columns: [table.checkVersionId, table.locationId],
      foreignColumns: [checkVersions.id, checkVersions.locationId],
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.checkScheduleId, table.locationId],
      foreignColumns: [checkSchedules.id, checkSchedules.locationId],
    }).onDelete("restrict"),
    foreignKey({
      name: "check_occurrences_target_location_fk",
      columns: [table.targetId, table.locationId],
      foreignColumns: [targets.id, targets.locationId],
    }).onDelete("restrict"),
    foreignKey({
      name: "check_occurrences_target_area_location_fk",
      columns: [table.targetAreaId, table.locationId],
      foreignColumns: [targets.id, targets.locationId],
    }).onDelete("restrict"),
    check(
      "check_occurrences_scheduled_time_valid",
      isTimeOfDay(table.scheduledTime),
    ),
  ],
).enableRLS();

export type CheckOccurrence = typeof checkOccurrences.$inferSelect;
export type NewCheckOccurrence = typeof checkOccurrences.$inferInsert;
