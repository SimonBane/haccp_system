import {
  isNotificationKind,
  notificationPushLifetimeMinutes,
  renderNotification,
  type AppLocale,
  currentInstant,
  isAfter,
} from "@haccp/shared";
import {
  flushReports,
  reportTaskError,
  reportTaskFailure,
} from "../../core/background.js";
import type { Db } from "../../core/db/client.js";
import { buildPushPayload } from "../../core/push/push-payload.js";
import { isPushConfigured, sendPush } from "../../core/push/push-sender.js";
import { logger } from "../../lib/logger.js";
import { toNotificationSettings } from "../notification-settings/notification-settings.repository.js";
import { pushSubscriptionRepository } from "../push-subscriptions/push-subscription.repository.js";
import {
  deliveryRepository,
  type DeliveryToSend,
} from "./delivery.repository.js";
import { decidePush } from "./push-decision.js";

const TASK = "send notifications";
const BATCH_SIZE = 20;
const MAX_RUN_MS = 40_000;
const MINUTE_MS = 60_000;
const UNKNOWN_KIND_WAIT_MS = 24 * 60 * MINUTE_MS;
/** The wait after each failed attempt; the attempt after the last wait is the final one. */
const RETRY_GAPS_MINUTES = [1, 2, 5, 15];

export type DeliverySummary = {
  sent: number;
  failed: number;
  retried: number;
  postponed: number;
};

type Outcome = keyof DeliverySummary;

const GIVE_UP_LEVELS = {
  "unknown kind": "warn",
  "data doesn't fit the kind": "warn",
  "lifetime over": "info",
  "no access": "info",
  "already read": "info",
  "turned off": "info",
  paused: "info",
  "outside working hours": "info",
  "attempts used up": "warn",
  "no time for another attempt": "warn",
} as const;

type GiveUpReason = keyof typeof GIVE_UP_LEVELS;

const msBetween = (from: Temporal.Instant, to: Temporal.Instant) =>
  to.epochMilliseconds - from.epochMilliseconds;

/** When to try again, or why not. */
function nextAttempt(
  attempts: number,
  retryAfterSeconds: number | null,
  expiresAt: Temporal.Instant,
): Temporal.Instant | GiveUpReason {
  if (attempts > RETRY_GAPS_MINUTES.length) return "attempts used up";

  const gapMs = RETRY_GAPS_MINUTES[attempts - 1] * MINUTE_MS;
  const waitMs = Math.max(gapMs, (retryAfterSeconds ?? 0) * 1000);
  const now = currentInstant();
  // Compared before adding: a service may ask for a wait past the last moment Temporal can hold.
  return waitMs < msBetween(now, expiresAt)
    ? now.add({ milliseconds: waitMs })
    : "no time for another attempt";
}

/** What logs and reports may name it by; the device's address is a secret. */
const idsOf = ({ id, notification }: DeliveryToSend) => ({
  notificationId: notification.id,
  deliveryId: id,
});

type Report = (error: unknown, ids: ReturnType<typeof idsOf>) => void;

async function deliver(
  db: Db,
  delivery: DeliveryToSend,
  decide: typeof decidePush,
  report: Report,
): Promise<Outcome> {
  const { id, attempts: used, notification, device, hasAccess } = delivery;
  const ids = idsOf(delivery);
  const giveUp = async (
    reason: GiveUpReason,
    attempts = used,
  ): Promise<Outcome> => {
    await deliveryRepository.record(db, id, {
      attempts,
      failedAt: currentInstant(),
    });
    logger[GIVE_UP_LEVELS[reason]]({ ...ids, reason }, "Delivery given up");
    return "failed";
  };

  const { kind, membershipId } = notification;
  const { createdAt } = notification;
  if (!isNotificationKind(kind)) {
    // Saved by a newer version, during a deploy or before a rollback: that one can send it.
    return msBetween(createdAt, currentInstant()) < UNKNOWN_KIND_WAIT_MS
      ? "postponed"
      : giveUp("unknown kind");
  }

  const expiresAt = createdAt.add({
    minutes: notificationPushLifetimeMinutes(kind),
  });
  const remainingMs = msBetween(currentInstant(), expiresAt);
  if (remainingMs <= 0) return giveUp("lifetime over");

  // After the lifetime, so a text that throws still runs out of time.
  const locale = device.locale as AppLocale;
  const text = renderNotification(kind, notification.data, locale);
  if (!text) return giveUp("data doesn't fit the kind");

  const decision = decide({
    membershipId,
    kind,
    hasAccess,
    isRead: notification.readAt !== null,
    settings: toNotificationSettings(delivery),
    timeZone: delivery.timeZone,
    now: currentInstant(),
  });
  if (decision.when === "never") return giveUp(decision.reason);
  if (decision.when === "later") {
    // A time already past would be due at once, again and again.
    if (isAfter(decision.at, currentInstant())) {
      await deliveryRepository.record(db, id, { nextAttemptAt: decision.at });
    }
    return "postponed";
  }

  const result = await sendPush(
    device,
    buildPushPayload({
      notificationId: notification.id,
      ...text,
      locationName: notification.locationName,
      locale,
    }),
    {
      notificationId: notification.id,
      ttlSeconds: Math.ceil(remainingMs / 1000),
    },
  );
  const attempts = used + 1;

  switch (result.status) {
    case "sent":
      await deliveryRepository.record(db, id, {
        attempts,
        sentAt: currentInstant(),
      });
      return "sent";
    case "gone":
      // Its deliveries go with it.
      await pushSubscriptionRepository.deleteById(db, device.id);
      logger.info(ids, "Device is gone");
      return "failed";
    case "failed": {
      logger.warn({ err: result.error, ...ids }, "Push failed");
      const next = nextAttempt(attempts, result.retryAfterSeconds, expiresAt);
      if (next instanceof Temporal.Instant) {
        await deliveryRepository.record(db, id, {
          attempts,
          nextAttemptAt: next,
        });
        return "retried";
      }
      const outcome = await giveUp(next, attempts);
      report(result.error, ids);
      return outcome;
    }
  }
}

let activeRun: Promise<void> | null = null;
let lookAgain = false;

async function sendWhileAsked(db: Db): Promise<void> {
  const stopAt = performance.now() + MAX_RUN_MS;
  try {
    do {
      lookAgain = false;
      await deliveryService.sendDue(db, { stopAt });
    } while (lookAgain && performance.now() < stopAt);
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
      reportTaskFailure(TASK, err),
    );
    return activeRun;
  },

  /** Sends whatever is due, for everyone. Safe to run several times at once. */
  async sendDue(
    db: Db,
    {
      decide = decidePush,
      stopAt = performance.now() + MAX_RUN_MS,
    }: { decide?: typeof decidePush; stopAt?: number } = {},
  ): Promise<DeliverySummary> {
    const summary = { sent: 0, failed: 0, retried: 0, postponed: 0 };
    if (!isPushConfigured()) return summary;

    let reported = false;
    const report: Report = (error, ids) => {
      reportTaskError(TASK, error, ids);
      reported = true;
    };

    try {
      while (performance.now() < stopAt) {
        const taken = await deliveryRepository.takeDue(db, BATCH_SIZE);
        if (taken.length === 0) break;

        const batch = await deliveryRepository.findForSending(db, taken);
        await Promise.all(
          batch.map(async (delivery) => {
            try {
              summary[await deliver(db, delivery, decide, report)] += 1;
            } catch (err) {
              const ids = idsOf(delivery);
              // Still taken, so it comes up again in a minute.
              logger.error({ err, ...ids }, "Delivery failed unexpectedly");
              report(err, ids);
            }
          }),
        );
      }
    } finally {
      if (reported) await flushReports();
    }
    return summary;
  },
};
