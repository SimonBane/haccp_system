import { sql } from "drizzle-orm";
import { boolean, pgTable, text, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { instant } from "./instant.js";

export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    clerkUserId: text("clerk_user_id"),
    firstName: text("first_name").notNull(),
    lastName: text("last_name").notNull(),
    email: text("email"),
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
    uniqueIndex("users_clerk_user_id_unique")
      .on(table.clerkUserId)
      .where(sql`${table.clerkUserId} is not null`),
    uniqueIndex("users_email_unique").on(sql`lower(${table.email})`),
  ],
).enableRLS();

export type User = typeof users.$inferSelect;
export type NewUser = typeof users.$inferInsert;
