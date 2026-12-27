import { sql } from "drizzle-orm";
import {
  foreignKey,
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { locations } from "./locations.js";
import { organizationMemberships } from "./organization-memberships.js";

export const notifications = pgTable(
  "notifications",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    organizationId: uuid("organization_id").notNull(),
    membershipId: uuid("membership_id").notNull(),
    locationId: uuid("location_id"),
    /** Checked by the API, not the database, so a new kind needs no migration. */
    kind: text("kind").notNull(),
    data: jsonb("data").notNull(),
    dedupeKey: text("dedupe_key"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    readAt: timestamp("read_at", { withTimezone: true }),
  },
  (table) => [
    foreignKey({
      name: "notifications_membership_organization_fk",
      columns: [table.membershipId, table.organizationId],
      foreignColumns: [
        organizationMemberships.id,
        organizationMemberships.organizationId,
      ],
    }).onDelete("cascade"),
    foreignKey({
      name: "notifications_location_organization_fk",
      columns: [table.locationId, table.organizationId],
      foreignColumns: [locations.id, locations.organizationId],
    }).onDelete("cascade"),
    unique("notifications_membership_id_dedupe_key_unique").on(
      table.membershipId,
      table.dedupeKey,
    ),
    // ORDER BY ... DESC means nulls first; drizzle's nulls-last default would force a sort.
    index("notifications_membership_id_created_at_id_idx").on(
      table.membershipId,
      table.createdAt.desc().nullsFirst(),
      table.id.desc().nullsFirst(),
    ),
    index("notifications_membership_id_unread_idx")
      .on(table.membershipId)
      .where(sql`${table.readAt} is null`),
    index("notifications_location_id_organization_id_idx").on(
      table.locationId,
      table.organizationId,
    ),
  ],
).enableRLS();

export type Notification = typeof notifications.$inferSelect;
export type NewNotification = typeof notifications.$inferInsert;
