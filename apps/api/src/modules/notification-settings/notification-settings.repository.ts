import {
  CHECK_SCHEDULE_ALL_WEEKDAYS,
  DEFAULT_NOTIFICATION_SETTINGS,
  type NotificationSettings,
  type WorkingHours,
  currentInstant,
  instantToIso,
} from "@haccp/shared";
import { eq, sql, type Column } from "drizzle-orm";
import type { DbClient } from "../../core/db/client.js";
import {
  notificationSettings,
  notificationWorkingHours,
  users,
} from "../../core/db/schema/index.js";

type StoredHours = Partial<WorkingHours> | null;

type SettingsRow = {
  enabled: boolean | null;
  pausedUntil: Temporal.Instant | null;
  workingHours: StoredHours;
};

type SettingsChanges = {
  enabled?: boolean;
  pausedUntil?: Temporal.Instant | null;
};

/** For a query that has the user's settings row left-joined. */
export function settingsColumns(db: DbClient, userId: Column) {
  const { weekday, startsAt, endsAt } = notificationWorkingHours;
  const hours = db
    .select({
      hours: sql`json_object_agg(${weekday}, json_build_object('from', ${startsAt}, 'to', ${endsAt}))`,
    })
    .from(notificationWorkingHours)
    .where(eq(notificationWorkingHours.userId, userId));

  return {
    enabled: notificationSettings.enabled,
    pausedUntil: notificationSettings.pausedUntil,
    workingHours: sql<StoredHours>`(${hours})`,
  };
}

export function toNotificationSettings(row: SettingsRow): NotificationSettings {
  const { enabled, pausedUntil, workingHours } = row;

  return {
    enabled: enabled ?? DEFAULT_NOTIFICATION_SETTINGS.enabled,
    pausedUntil: pausedUntil ? instantToIso(pausedUntil) : null,
    workingHours:
      workingHours &&
      (Object.fromEntries(
        CHECK_SCHEDULE_ALL_WEEKDAYS.map((day) => [
          day,
          workingHours[day] ?? null,
        ]),
      ) as WorkingHours),
  };
}

export const notificationSettingsRepository = {
  async find(db: DbClient, userId: string): Promise<NotificationSettings> {
    const [row] = await db
      .select(settingsColumns(db, users.id))
      .from(users)
      .leftJoin(notificationSettings, eq(notificationSettings.userId, users.id))
      .where(eq(users.id, userId));
    return toNotificationSettings(row);
  },

  /** Also locks the row until the transaction ends, so one person's changes take turns. */
  async upsert(
    db: DbClient,
    userId: string,
    changes: SettingsChanges = {},
  ): Promise<void> {
    await db
      .insert(notificationSettings)
      .values({ userId, ...changes })
      .onConflictDoUpdate({
        target: notificationSettings.userId,
        // Never empty: drizzle refuses that, and doing nothing takes no lock.
        set: { ...changes, updatedAt: currentInstant() },
      });
  },

  async replaceHours(
    db: DbClient,
    userId: string,
    workingHours: WorkingHours | null,
  ): Promise<void> {
    await db
      .delete(notificationWorkingHours)
      .where(eq(notificationWorkingHours.userId, userId));

    const rows = Object.entries(workingHours ?? {}).flatMap(
      ([weekday, range]) =>
        range
          ? [{ userId, weekday, startsAt: range.from, endsAt: range.to }]
          : [],
    );
    if (rows.length > 0) {
      await db.insert(notificationWorkingHours).values(rows);
    }
  },
};
