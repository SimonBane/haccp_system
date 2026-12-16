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
import { organizations } from "./organizations.js";

export const forms = pgTable(
  "forms",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    locationId: uuid("location_id").notNull(),
    organizationId: uuid("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    category: text("category").notNull(),
    appliesTo: text("applies_to").notNull(),
    /** Staff may log it from Today whenever it happens, with the form's own limits. */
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
      name: "forms_location_organization_fk",
      columns: [table.locationId, table.organizationId],
      foreignColumns: [locations.id, locations.organizationId],
    }).onDelete("restrict"),
    // Versions and schedules reference this pair, so they cannot sit at another location.
    unique("forms_id_location_id_unique").on(table.id, table.locationId),
    // Names are unique ignoring case; archived forms free theirs; also serves location_id lookups as its left prefix.
    uniqueIndex("forms_location_id_name_active_unique")
      .on(table.locationId, sql`lower(${table.name})`)
      .where(sql`${table.archivedAt} IS NULL`),
    // Same limit as FORM_NAME_MAX_LENGTH in @haccp/shared.
    check(
      "forms_name_length",
      sql`char_length(${table.name}) BETWEEN 1 AND 100`,
    ),
    check(
      "forms_applies_to_valid",
      sql`${table.appliesTo} IN ('per_item', 'location')`,
    ),
  ],
).enableRLS();

export type Form = typeof forms.$inferSelect;
export type NewForm = typeof forms.$inferInsert;
