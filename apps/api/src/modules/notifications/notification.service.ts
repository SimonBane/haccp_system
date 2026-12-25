import {
  LIVE_EVENT,
  parseNotificationData,
  type NotificationData,
  type NotificationKind,
  type NotificationListResponse,
  type NotificationResponse,
} from "@haccp/shared";
import {
  afterCommit,
  transactionWithEffects,
  type EffectTransaction,
} from "../../core/db/after-commit.js";
import { db as sharedDb, type Db } from "../../core/db/client.js";
import { InternalError, NotFoundError } from "../../core/errors/app-errors.js";
import { publishLive } from "../../core/live/live.js";
import { env } from "../../env.js";
import type { AppMemberContext } from "../../types.js";
import {
  recipientRepository,
  type RecipientSelector,
} from "../memberships/recipient.repository.js";
import { deliveryRepository } from "./delivery.repository.js";
import { deliveryService } from "./delivery.service.js";
import { toNotificationResponse } from "./notification.mapper.js";
import { notificationRepository } from "./notification.repository.js";

const PAGE_SIZE = 20;
const RETENTION_DAYS = 90;
const NOT_FOUND = "Notification not found";

export type NotifyInput<K extends NotificationKind> = {
  organizationId: string;
  kind: K;
  data: NotificationData<K>;
  /** Both together means these members, if they have access. */
  to: RecipientSelector;
  exceptUserId?: string;
  dedupeKey?: string;
};

export const notificationService = {
  /** Takes the feature's transaction, so a rollback removes the notification too. The ping and pushes follow the commit. */
  async notify<K extends NotificationKind>(
    tx: EffectTransaction,
    { organizationId, kind, data, to, exceptUserId, dedupeKey }: NotifyInput<K>,
  ): Promise<void> {
    let parsed: NotificationData<K>;
    try {
      parsed = parseNotificationData(kind, data);
    } catch (cause) {
      // A bare ZodError answers 400 and is never reported, yet this is our bug.
      throw new InternalError(`Notification data doesn't fit kind "${kind}"`, {
        cause,
      });
    }
    const recipients = await recipientRepository.findActive(tx, {
      ...to,
      organizationId,
      exceptUserId,
    });

    const saved = await notificationRepository.insertMany(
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
    const notified = new Set(saved.map((row) => row.membershipId));
    publishLive(
      tx,
      LIVE_EVENT.NOTIFICATIONS,
      recipients
        .filter(({ membershipId }) => notified.has(membershipId))
        .map(({ clerkUserId }) => clerkUserId),
    );

    // The live job would push whatever a preview leaves waiting in its database.
    if (env.isPreview) return;

    const waiting = await deliveryRepository.createFor(
      tx,
      saved.map((row) => row.id),
    );
    if (waiting === 0) return;

    afterCommit(tx, "send notifications", () =>
      deliveryService.sendSoon(sharedDb),
    );
  },

  async list(
    db: Db,
    member: AppMemberContext,
    cursor?: string,
  ): Promise<NotificationListResponse> {
    const [rows, unreadCount] = await Promise.all([
      // One extra row tells whether another page follows.
      notificationRepository.findPage(db, member, {
        after: cursor,
        limit: PAGE_SIZE + 1,
      }),
      notificationRepository.countUnread(db, member),
    ]);
    const page = rows.slice(0, PAGE_SIZE);

    return {
      items: page.map(toNotificationResponse),
      unreadCount,
      nextCursor: rows.length > PAGE_SIZE ? page[page.length - 1].id : null,
    };
  },

  async get(
    db: Db,
    member: AppMemberContext,
    id: string,
  ): Promise<NotificationResponse> {
    const row = await notificationRepository.findById(db, member, id);
    if (!row) throw new NotFoundError(NOT_FOUND);
    return toNotificationResponse(row);
  },

  async markRead(db: Db, member: AppMemberContext, id: string): Promise<void> {
    await transactionWithEffects(db, async (tx) => {
      if (await notificationRepository.markRead(tx, member, id)) {
        publishLive(tx, LIVE_EVENT.NOTIFICATIONS, [member.clerkUserId]);
        return;
      }
      const found = await notificationRepository.findById(tx, member, id);
      if (!found) throw new NotFoundError(NOT_FOUND);
    });
  },

  async markAllRead(
    db: Db,
    member: AppMemberContext,
    upTo: string,
  ): Promise<void> {
    await transactionWithEffects(db, async (tx) => {
      const marked = await notificationRepository.markAllRead(tx, member, upTo);
      if (marked > 0) {
        publishLive(tx, LIVE_EVENT.NOTIFICATIONS, [member.clerkUserId]);
      }
    });
  },

  async deleteExpired(db: Db): Promise<{ deleted: number }> {
    const deleted = await notificationRepository.deleteOlderThan(
      db,
      RETENTION_DAYS,
    );
    return { deleted };
  },
};
