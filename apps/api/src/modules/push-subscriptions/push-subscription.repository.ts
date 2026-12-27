import { and, eq, ne } from "drizzle-orm";
import type { DbClient } from "../../core/db/client.js";
import {
  pushSubscriptions,
  type NewPushSubscription,
} from "../../core/db/schema/index.js";

export const pushSubscriptionRepository = {
  async deleteOtherOwners(
    db: DbClient,
    userId: string,
    endpoint: string,
  ): Promise<void> {
    await db
      .delete(pushSubscriptions)
      .where(
        and(
          eq(pushSubscriptions.endpoint, endpoint),
          ne(pushSubscriptions.userId, userId),
        ),
      );
  },

  async upsert(db: DbClient, row: NewPushSubscription): Promise<void> {
    const { userId, p256dh, auth, locale } = row;

    await db
      .insert(pushSubscriptions)
      .values(row)
      // The user too: someone else may have registered it since the delete above.
      .onConflictDoUpdate({
        target: pushSubscriptions.endpoint,
        set: { userId, p256dh, auth, locale },
      });
  },

  async deleteById(db: DbClient, id: string): Promise<void> {
    await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, id));
  },

  async deleteOwn(
    db: DbClient,
    userId: string,
    endpoint: string,
  ): Promise<void> {
    await db
      .delete(pushSubscriptions)
      .where(
        and(
          eq(pushSubscriptions.endpoint, endpoint),
          eq(pushSubscriptions.userId, userId),
        ),
      );
  },
};
