import { sql } from "drizzle-orm";
import { boolean, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { instant } from "./instant.js";

export const organizations = pgTable(
  "organizations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    clerkOrgId: text("clerk_org_id").notNull(),
    name: text("name").notNull(),
    timezone: text("timezone").notNull().default("Europe/Sofia"),
    locale: text("locale").notNull().default("bg"),
    multipleLocationsEnabled: boolean("multiple_locations_enabled")
      .notNull()
      .default(false),
    imageUrl: text("image_url").notNull().default(""),
    hasImage: boolean("has_image").notNull().default(false),
    deletedAt: instant("deleted_at"),
    createdAt: instant("created_at")
      .default(sql`now()`)
      .notNull(),
    updatedAt: instant("updated_at")
      .default(sql`now()`)
      .notNull()
      .$onUpdate(() => Temporal.Now.instant()),
  },
  (table) => [
    uniqueIndex("organizations_clerk_org_id_unique").on(table.clerkOrgId),
  ],
).enableRLS();

export type Organization = typeof organizations.$inferSelect;
export type NewOrganization = typeof organizations.$inferInsert;
