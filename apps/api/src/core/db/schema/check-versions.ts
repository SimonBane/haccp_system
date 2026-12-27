import type { FormDefinition } from "@haccp/shared";
import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  integer,
  jsonb,
  pgTable,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { checks } from "./checks.js";
import { instant } from "./instant.js";

/** Rows are never updated: every saved definition is a new version that records point at. */
export const checkVersions = pgTable(
  "check_versions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    checkId: uuid("check_id").notNull(),
    locationId: uuid("location_id").notNull(),
    version: integer("version").notNull(),
    definition: jsonb("definition").$type<FormDefinition>().notNull(),
    /** Read by the Records query, which pages a check without a measurement room by room. */
    hasMeasurement: boolean("has_measurement")
      .generatedAlwaysAs(
        sql`jsonb_path_exists("definition", '$.fields[*] ? (@.type == "measurement")')`,
      )
      .notNull(),
    createdAt: instant("created_at")
      .default(sql`now()`)
      .notNull(),
  },
  (table) => [
    // Composite keys carry the location so nothing can use another location's check.
    foreignKey({
      name: "check_versions_check_location_fk",
      columns: [table.checkId, table.locationId],
      foreignColumns: [checks.id, checks.locationId],
    }).onDelete("restrict"),
    unique("check_versions_id_location_id_unique").on(
      table.id,
      table.locationId,
    ),
    unique("check_versions_check_id_version_unique").on(
      table.checkId,
      table.version,
    ),
    check("check_versions_version_positive", sql`${table.version} > 0`),
  ],
).enableRLS();

export type CheckVersion = typeof checkVersions.$inferSelect;
export type NewCheckVersion = typeof checkVersions.$inferInsert;
