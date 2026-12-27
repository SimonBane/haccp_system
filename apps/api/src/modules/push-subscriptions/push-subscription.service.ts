import type { PushSubscriptionInput } from "@haccp/shared";
import type { Db } from "../../core/db/client.js";
import { pushSubscriptionRepository } from "./push-subscription.repository.js";

export const pushSubscriptionService = {
  async register(
    db: Db,
    userId: string,
    { endpoint, keys, locale }: PushSubscriptionInput,
  ): Promise<void> {
    await db.transaction(async (tx) => {
      // Deleted rather than updated, so nothing waiting for the previous person follows.
      await pushSubscriptionRepository.deleteOtherOwners(tx, userId, endpoint);
      await pushSubscriptionRepository.upsert(tx, {
        userId,
        endpoint,
        p256dh: keys.p256dh,
        auth: keys.auth,
        locale,
      });
    });
  },

  async remove(db: Db, userId: string, endpoint: string): Promise<void> {
    await pushSubscriptionRepository.deleteOwn(db, userId, endpoint);
  },
};
