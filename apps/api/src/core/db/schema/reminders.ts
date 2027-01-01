import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  integer,
  pgTable,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { checks } from "./checks.js";
import { instant } from "./instant.js";
import { locations } from "./locations.js";

export const reminders = pgTable(
  "reminders",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    /** Implied by the location today; later kinds of reminder have none. */
    organizationId: uuid("organization_id").notNull(),
    locationId: uuid("location_id").notNull(),
    checkId: uuid("check_id").notNull(),
    /** From each check time, never the completion window: negative before, 0 at, positive after. */
    offsetMinutes: integer("offset_minutes").notNull(),
    createdAt: instant("created_at")
      .default(sql`now()`)
      .notNull(),
  },
  (table) => [
    foreignKey({
      name: "reminders_location_organization_fk",
      columns: [table.locationId, table.organizationId],
      foreignColumns: [locations.id, locations.organizationId],
    }).onDelete("restrict"),
    foreignKey({
      name: "reminders_check_location_fk",
      columns: [table.checkId, table.locationId],
      foreignColumns: [checks.id, checks.locationId],
    }).onDelete("cascade"),
    unique("reminders_check_id_offset_minutes_unique").on(
      table.checkId,
      table.offsetMinutes,
    ),
    check(
      "reminders_offset_minutes_range",
      sql`${table.offsetMinutes} BETWEEN -1440 AND 1440`,
    ),
  ],
).enableRLS();

export type Reminder = typeof reminders.$inferSelect;
export type NewReminder = typeof reminders.$inferInsert;
