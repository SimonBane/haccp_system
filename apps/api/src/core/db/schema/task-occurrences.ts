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
import { formVersions } from "./form-versions.js";
import { locations } from "./locations.js";
import { targets } from "./targets.js";
import { taskTemplates } from "./task-templates.js";
import { isTimeOfDay } from "./time-of-day.js";

export const taskOccurrences = pgTable(
  "task_occurrences",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    locationId: uuid("location_id").notNull(),
    organizationId: uuid("organization_id").notNull(),
    taskTemplateId: uuid("task_template_id").notNull(),
    occurrenceDate: date("occurrence_date").notNull(),
    scheduledTime: text("scheduled_time").notNull(),
    availableAt: timestamp("available_at", { withTimezone: true }).notNull(),
    dueAt: timestamp("due_at", { withTimezone: true }),
    title: text("title").notNull(),
    formVersionId: uuid("form_version_id").notNull(),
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
    // NULLS NOT DISTINCT keeps one untargeted occurrence per slot; also covers taskTemplateId-only lookups.
    unique("task_occurrences_template_target_date_time_unique")
      .on(
        table.taskTemplateId,
        table.targetId,
        table.occurrenceDate,
        table.scheduledTime,
      )
      .nullsNotDistinct(),
    unique("task_occurrences_id_location_id_unique").on(
      table.id,
      table.locationId,
    ),
    index("task_occurrences_location_date_time_id_idx").on(
      table.locationId,
      table.occurrenceDate,
      table.scheduledTime,
      table.id,
    ),
    foreignKey({
      name: "task_occurrences_location_organization_fk",
      columns: [table.locationId, table.organizationId],
      foreignColumns: [locations.id, locations.organizationId],
    }).onDelete("restrict"),
    foreignKey({
      name: "task_occurrences_form_version_organization_fk",
      columns: [table.formVersionId, table.organizationId],
      foreignColumns: [formVersions.id, formVersions.organizationId],
    }).onDelete("restrict"),
    foreignKey({
      columns: [table.taskTemplateId, table.locationId],
      foreignColumns: [taskTemplates.id, taskTemplates.locationId],
    }).onDelete("restrict"),
    foreignKey({
      name: "task_occurrences_target_location_fk",
      columns: [table.targetId, table.locationId],
      foreignColumns: [targets.id, targets.locationId],
    }).onDelete("restrict"),
    foreignKey({
      name: "task_occurrences_target_area_location_fk",
      columns: [table.targetAreaId, table.locationId],
      foreignColumns: [targets.id, targets.locationId],
    }).onDelete("restrict"),
    check(
      "task_occurrences_scheduled_time_valid",
      isTimeOfDay(table.scheduledTime),
    ),
  ],
).enableRLS();

export type TaskOccurrence = typeof taskOccurrences.$inferSelect;
export type NewTaskOccurrence = typeof taskOccurrences.$inferInsert;
