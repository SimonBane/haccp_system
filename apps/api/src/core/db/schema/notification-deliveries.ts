import { sql } from "drizzle-orm";
import {
  foreignKey,
  index,
  integer,
  pgTable,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { notifications } from "./notifications.js";
import { pushSubscriptions } from "./push-subscriptions.js";

/** One row per notification and device; neither sent nor failed means still to be sent. */
export const notificationDeliveries = pgTable(
  "notification_deliveries",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    notificationId: uuid("notification_id").notNull(),
    pushSubscriptionId: uuid("push_subscription_id").notNull(),
    attempts: integer("attempts").notNull().default(0),
    nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    sentAt: timestamp("sent_at", { withTimezone: true }),
    failedAt: timestamp("failed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    foreignKey({
      name: "notification_deliveries_notification_fk",
      columns: [table.notificationId],
      foreignColumns: [notifications.id],
    }).onDelete("cascade"),
    foreignKey({
      name: "notification_deliveries_push_subscription_fk",
      columns: [table.pushSubscriptionId],
      foreignColumns: [pushSubscriptions.id],
    }).onDelete("cascade"),
    unique("notification_deliveries_notification_id_subscription_id_unique").on(
      table.notificationId,
      table.pushSubscriptionId,
    ),
    index("notification_deliveries_push_subscription_id_idx").on(
      table.pushSubscriptionId,
    ),
    index("notification_deliveries_next_attempt_at_waiting_idx")
      .on(table.nextAttemptAt)
      .where(sql`${table.sentAt} is null and ${table.failedAt} is null`),
  ],
).enableRLS();

export type NotificationDelivery = typeof notificationDeliveries.$inferSelect;
export type NewNotificationDelivery =
  typeof notificationDeliveries.$inferInsert;
