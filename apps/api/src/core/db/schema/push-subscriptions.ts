import { index, pgTable, text, unique, uuid } from "drizzle-orm/pg-core";
import { users } from "./users.js";
import { sql } from "drizzle-orm";
import { instant } from "./instant.js";

/** One row per browser, owned by whoever is signed in there. */
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    locale: text("locale").notNull(),
    createdAt: instant("created_at")
      .default(sql`now()`)
      .notNull(),
    updatedAt: instant("updated_at")
      .default(sql`now()`)
      .notNull()
      .$onUpdate(() => Temporal.Now.instant()),
  },
  (table) => [
    unique("push_subscriptions_endpoint_unique").on(table.endpoint),
    index("push_subscriptions_user_id_idx").on(table.userId),
  ],
).enableRLS();

export type NewPushSubscription = typeof pushSubscriptions.$inferInsert;
