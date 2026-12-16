import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  pgTable,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { locations } from "./locations.js";

export const checks = pgTable(
  "checks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    locationId: uuid("location_id").notNull(),
    name: text("name").notNull(),
    category: text("category").notNull(),
    appliesTo: text("applies_to").notNull(),
    /** Staff may log it from Today whenever it happens, with the check's own limits. */
    onDemand: boolean("on_demand").notNull().default(false),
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
    foreignKey({
      name: "checks_location_fk",
      columns: [table.locationId],
      foreignColumns: [locations.id],
    }).onDelete("restrict"),
    // Versions and schedules reference this pair, so they cannot sit at another location.
    unique("checks_id_location_id_unique").on(table.id, table.locationId),
    // Names are unique ignoring case; archived checks free theirs; also serves location_id lookups as its left prefix.
    uniqueIndex("checks_location_id_name_active_unique")
      .on(table.locationId, sql`lower(${table.name})`)
      .where(sql`${table.archivedAt} IS NULL`),
    // Same limit as CHECK_NAME_MAX_LENGTH in @haccp/shared.
    check(
      "checks_name_length",
      sql`char_length(${table.name}) BETWEEN 1 AND 100`,
    ),
    check(
      "checks_applies_to_valid",
      sql`${table.appliesTo} IN ('per_item', 'location')`,
    ),
  ],
).enableRLS();

export type Check = typeof checks.$inferSelect;
export type NewCheck = typeof checks.$inferInsert;
