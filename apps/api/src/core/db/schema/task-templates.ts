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
import { forms } from "./forms.js";
import { locations } from "./locations.js";
import { isTimeOfDayList } from "./time-of-day.js";

export const taskTemplates = pgTable(
  "task_templates",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    locationId: uuid("location_id").notNull(),
    organizationId: uuid("organization_id").notNull(),
    formId: uuid("form_id").notNull(),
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
    index("task_templates_location_id_idx").on(table.locationId),
    index("task_templates_form_id_idx").on(table.formId),
    foreignKey({
      name: "task_templates_location_organization_fk",
      columns: [table.locationId, table.organizationId],
      foreignColumns: [locations.id, locations.organizationId],
    }).onDelete("restrict"),
    foreignKey({
      name: "task_templates_form_organization_fk",
      columns: [table.formId, table.organizationId],
      foreignColumns: [forms.id, forms.organizationId],
    }).onDelete("restrict"),
    unique("task_templates_id_location_id_unique").on(
      table.id,
      table.locationId,
    ),
    // Same values as taskTemplateWeekdaySchema in @haccp/shared.
    check(
      "task_templates_weekdays_valid",
      sql`cardinality(${table.weekdays}) > 0 AND ${table.weekdays} <@ ARRAY['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday']::text[]`,
    ),
    check(
      "task_templates_scheduled_times_valid",
      isTimeOfDayList(table.scheduledTimes),
    ),
    check(
      "task_templates_completion_opens_before_range",
      sql`${table.completionOpensBeforeMinutes} >= 0 AND ${table.completionOpensBeforeMinutes} <= 1440`,
    ),
    check(
      "task_templates_completion_due_after_range",
      sql`${table.completionDueAfterMinutes} IS NULL OR (${table.completionDueAfterMinutes} >= 0 AND ${table.completionDueAfterMinutes} <= 1440)`,
    ),
  ],
).enableRLS();

export type TaskTemplate = typeof taskTemplates.$inferSelect;
export type NewTaskTemplate = typeof taskTemplates.$inferInsert;
