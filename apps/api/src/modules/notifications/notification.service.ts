import {
  parseNotificationData,
  type NotificationData,
  type NotificationKind,
} from "@haccp/shared";
import type { DbTransaction } from "../../core/db/client.js";
import { recipientRepository } from "../memberships/recipient.repository.js";
import { notificationRepository } from "./notification.repository.js";

export type NotifyInput<K extends NotificationKind> = {
  organizationId: string;
  kind: K;
  data: NotificationData<K>;
  /** At least one of the two; both together means these members, if they have access. */
  to:
    | { locationId: string; membershipIds?: string[] }
    | { membershipIds: string[]; locationId?: never };
  exceptUserId?: string;
  dedupeKey?: string;
};

export const notificationService = {
  /** Takes the feature's transaction, so a rollback removes the notification too. */
  async notify<K extends NotificationKind>(
    tx: DbTransaction,
    { organizationId, kind, data, to, exceptUserId, dedupeKey }: NotifyInput<K>,
  ): Promise<void> {
    const parsed = parseNotificationData(kind, data);
    const recipients = await recipientRepository.findActive(tx, {
      organizationId,
      locationId: to.locationId,
      membershipIds: to.membershipIds,
      exceptUserId,
    });

    await notificationRepository.insertMany(
      tx,
      recipients.map(({ membershipId }) => ({
        organizationId,
        membershipId,
        locationId: to.locationId,
        kind,
        data: parsed,
        dedupeKey,
      })),
    );
  },
};
