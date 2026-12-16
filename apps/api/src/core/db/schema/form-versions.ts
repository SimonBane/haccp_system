import type { FormDefinition } from "@haccp/shared";
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  integer,
  jsonb,
  pgTable,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { forms } from "./forms.js";

/** Rows are never updated: every saved definition is a new version that records point at. */
export const formVersions = pgTable(
  "form_versions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    formId: uuid("form_id").notNull(),
    locationId: uuid("location_id").notNull(),
    organizationId: uuid("organization_id").notNull(),
    version: integer("version").notNull(),
    definition: jsonb("definition").$type<FormDefinition>().notNull(),
    /** Read by the Records query, which pages a form without a measurement room by room. */
    hasMeasurement: boolean("has_measurement")
      .generatedAlwaysAs(
        sql`jsonb_path_exists("definition", '$.fields[*] ? (@.type == "measurement")')`,
      )
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    // Composite keys carry the location so nothing can use another location's form.
    foreignKey({
      name: "form_versions_form_location_fk",
      columns: [table.formId, table.locationId],
      foreignColumns: [forms.id, forms.locationId],
    }).onDelete("restrict"),
    unique("form_versions_id_location_id_unique").on(
      table.id,
      table.locationId,
    ),
    unique("form_versions_form_id_version_unique").on(
      table.formId,
      table.version,
    ),
    check("form_versions_version_positive", sql`${table.version} > 0`),
  ],
).enableRLS();

export type FormVersion = typeof formVersions.$inferSelect;
export type NewFormVersion = typeof formVersions.$inferInsert;
