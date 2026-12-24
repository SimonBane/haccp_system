import {
  isNotificationKind,
  notificationPushLifetimeMinutes,
  renderNotification,
  type AppLocale,
} from "@haccp/shared";
import { reportTaskFailure } from "../../core/background.js";
import type { Db } from "../../core/db/client.js";
import { buildPushPayload } from "../../core/push/push-payload.js";
import { isPushConfigured, sendPush } from "../../core/push/push-sender.js";
import { logger } from "../../lib/logger.js";
import { pushSubscriptionRepository } from "../push-subscriptions/push-subscription.repository.js";
import {
  deliveryRepository,
  type DeliveryToSend,
} from "./delivery.repository.js";
import { decidePush } from "./push-decision.js";

const BATCH_SIZE = 20;
const MAX_RUN_MS = 40_000;
const MINUTE_MS = 60_000;
/** The wait after each failed attempt; the attempt after the last wait is the final one. */
const RETRY_GAPS_MINUTES = [1, 2, 5, 15];

export type DeliverySummary = {
  sent: number;
  failed: number;
  retried: number;
  postponed: number;
};

type Outcome = keyof DeliverySummary;

/** When to try again, or null to give up. */
function nextAttempt(
  attempts: number,
  retryAfterSeconds: number | null,
  expiresAt: number,
): Date | null {
  if (attempts > RETRY_GAPS_MINUTES.length) return null;

  const gapMs = RETRY_GAPS_MINUTES[attempts - 1] * MINUTE_MS;
  const at = Date.now() + Math.max(gapMs, (retryAfterSeconds ?? 0) * 1000);
  return at < expiresAt ? new Date(at) : null;
}

async function deliver(
  db: Db,
  { id, attempts: used, notification, device, hasAccess }: DeliveryToSend,
  decide: typeof decidePush,
): Promise<Outcome> {
  const giveUp = async (attempts = used): Promise<Outcome> => {
    await deliveryRepository.record(db, id, { attempts, failedAt: new Date() });
    return "failed";
  };

  const { kind, membershipId } = notification;
  const locale = device.locale as AppLocale;
  const text = renderNotification(kind, notification.data, locale);
  if (!text || !isNotificationKind(kind)) return giveUp();

  const expiresAt =
    notification.createdAt.getTime() +
    notificationPushLifetimeMinutes(kind) * MINUTE_MS;
  const remainingMs = expiresAt - Date.now();
  if (remainingMs <= 0) return giveUp();

  const decision = decide({ membershipId, kind, hasAccess });
  if (decision.when === "never") return giveUp();
  if (decision.when === "later") {
    // A time already past would be due at once, again and again.
    if (decision.at.getTime() > Date.now()) {
      await deliveryRepository.record(db, id, { nextAttemptAt: decision.at });
    }
    return "postponed";
  }

  const result = await sendPush(
    device,
    buildPushPayload({ notificationId: notification.id, ...text, locale }),
    {
      notificationId: notification.id,
      ttlSeconds: Math.ceil(remainingMs / 1000),
    },
  );
  const attempts = used + 1;

  switch (result.status) {
    case "sent":
      await deliveryRepository.record(db, id, { attempts, sentAt: new Date() });
      return "sent";
    case "gone":
      // Its deliveries go with it.
      await pushSubscriptionRepository.deleteById(db, device.id);
      return "failed";
    case "failed": {
      logger.warn(
        { err: result.error, notificationId: notification.id, deliveryId: id },
        "Push failed",
      );
      const nextAttemptAt = nextAttempt(
        attempts,
        result.retryAfterSeconds,
        expiresAt,
      );
      if (!nextAttemptAt) return giveUp(attempts);
      await deliveryRepository.record(db, id, { attempts, nextAttemptAt });
      return "retried";
    }
  }
}

let activeRun: Promise<void> | null = null;
let lookAgain = false;

async function sendWhileAsked(db: Db): Promise<void> {
  const stopAt = Date.now() + MAX_RUN_MS;
  try {
    do {
      lookAgain = false;
      await deliveryService.sendDue(db, { stopAt });
    } while (lookAgain && Date.now() < stopAt);
  } finally {
    // In the same step as the check above, or a call in between would be lost.
    activeRun = null;
  }
}

export const deliveryService = {
  /** For after a commit. One run per instance: a call during one makes it look again. Never rejects. */
  sendSoon(db: Db): Promise<void> {
    lookAgain = true;
    activeRun ??= sendWhileAsked(db).catch((err: unknown) =>
      reportTaskFailure("send notifications", err),
    );
    return activeRun;
  },

  /** Sends whatever is due, for everyone. Safe to run several times at once. */
  async sendDue(
    db: Db,
    {
      decide = decidePush,
      stopAt = Date.now() + MAX_RUN_MS,
    }: { decide?: typeof decidePush; stopAt?: number } = {},
  ): Promise<DeliverySummary> {
    const summary = { sent: 0, failed: 0, retried: 0, postponed: 0 };
    if (!isPushConfigured()) return summary;

    while (Date.now() < stopAt) {
      const ids = await deliveryRepository.takeDue(db, BATCH_SIZE);
      if (ids.length === 0) break;

      const batch = await deliveryRepository.findForSending(db, ids);
      await Promise.all(
        batch.map(async (delivery) => {
          try {
            summary[await deliver(db, delivery, decide)] += 1;
          } catch (err) {
            // Still taken, so it comes up again in a minute.
            logger.error(
              {
                err,
                notificationId: delivery.notification.id,
                deliveryId: delivery.id,
              },
              "Delivery failed unexpectedly",
            );
          }
        }),
      );
    }
    return summary;
  },
};
