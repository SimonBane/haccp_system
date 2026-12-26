import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  foreignKey,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { isTimeOfDay } from "./time-of-day.js";
import { users } from "./users.js";

/** One row per person; without one they have the defaults. */
export const notificationSettings = pgTable("notification_settings", {
  userId: uuid("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  enabled: boolean("enabled").notNull().default(true),
  pausedUntil: timestamp("paused_until", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull()
    .$onUpdate(() => new Date()),
}).enableRLS();

/** A weekday without a row is a day off, except that no rows at all means any time. */
export const notificationWorkingHours = pgTable(
  "notification_working_hours",
  {
    userId: uuid("user_id").notNull(),
    weekday: text("weekday").notNull(),
    startsAt: text("starts_at").notNull(),
    /** "00:00" is midnight at the end of that day. */
    endsAt: text("ends_at").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.userId, table.weekday] }),
    // Named by hand: drizzle's default is longer than Postgres allows.
    foreignKey({
      name: "notification_working_hours_settings_fk",
      columns: [table.userId],
      foreignColumns: [notificationSettings.userId],
    }).onDelete("cascade"),
    // Same values as checkScheduleWeekdaySchema in @haccp/shared.
    check(
      "notification_working_hours_weekday_valid",
      sql`${table.weekday} IN ('monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday')`,
    ),
    check(
      "notification_working_hours_times_valid",
      sql`${isTimeOfDay(table.startsAt)} AND ${isTimeOfDay(table.endsAt)}`,
    ),
    check(
      "notification_working_hours_range_valid",
      sql`${table.endsAt} = '00:00' OR ${table.startsAt} < ${table.endsAt}`,
    ),
  ],
).enableRLS();
