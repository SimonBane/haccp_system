import type { DbClient } from "../../core/db/client.js";
import {
  notifications,
  type NewNotification,
} from "../../core/db/schema/index.js";

export const notificationRepository = {
  /** A row whose recipient already has one with its dedupe key is skipped. */
  async insertMany(db: DbClient, rows: NewNotification[]): Promise<void> {
    if (rows.length === 0) return;

    await db
      .insert(notifications)
      .values(rows)
      .onConflictDoNothing({
        target: [notifications.membershipId, notifications.dedupeKey],
      });
  },
};
