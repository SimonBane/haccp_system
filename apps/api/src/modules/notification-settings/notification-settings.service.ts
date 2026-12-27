import {
  LIVE_EVENT,
  pauseEnd,
  type NotificationSettings,
  type PauseNotifications,
  type UpdateNotificationSettings,
  currentInstant,
} from "@haccp/shared";
import {
  transactionWithEffects,
  type EffectTransaction,
} from "../../core/db/after-commit.js";
import type { Db } from "../../core/db/client.js";
import { ValidationError } from "../../core/errors/app-errors.js";
import { publishLive } from "../../core/live/live.js";
import { notificationSettingsRepository } from "./notification-settings.repository.js";

type Person = { userId: string; clerkUserId: string };

/** `write` starts with the upsert, whose lock keeps simultaneous changes apart. */
function change(
  db: Db,
  { userId, clerkUserId }: Person,
  write: (tx: EffectTransaction) => Promise<void>,
): Promise<NotificationSettings> {
  return transactionWithEffects(db, async (tx) => {
    await write(tx);
    publishLive(tx, LIVE_EVENT.NOTIFICATION_SETTINGS, [clerkUserId]);
    return notificationSettingsRepository.find(tx, userId);
  });
}

export const notificationSettingsService = {
  get(db: Db, userId: string): Promise<NotificationSettings> {
    return notificationSettingsRepository.find(db, userId);
  },

  update(
    db: Db,
    person: Person,
    { enabled, workingHours }: UpdateNotificationSettings,
  ): Promise<NotificationSettings> {
    return change(db, person, async (tx) => {
      await notificationSettingsRepository.upsert(tx, person.userId, {
        enabled,
        // Off and on both end the pause, so on is really on.
        pausedUntil: enabled === undefined ? undefined : null,
      });
      if (workingHours !== undefined) {
        await notificationSettingsRepository.replaceHours(
          tx,
          person.userId,
          workingHours,
        );
      }
    });
  },

  pause(
    db: Db,
    person: Person,
    pause: PauseNotifications,
    timeZone: string,
    now = currentInstant(),
  ): Promise<NotificationSettings> {
    return change(db, person, async (tx) => {
      await notificationSettingsRepository.upsert(tx, person.userId);
      // Read under the lock, so the end follows the hours as they are now.
      const { workingHours } = await notificationSettingsRepository.find(
        tx,
        person.userId,
      );
      const pausedUntil = pauseEnd(pause, { workingHours, now, timeZone });
      if (!pausedUntil) {
        throw new ValidationError(
          "The pause must end in the future, within a year",
        );
      }
      await notificationSettingsRepository.upsert(tx, person.userId, {
        pausedUntil,
      });
    });
  },

  resume(db: Db, person: Person): Promise<NotificationSettings> {
    return change(db, person, (tx) =>
      notificationSettingsRepository.upsert(tx, person.userId, {
        pausedUntil: null,
      }),
    );
  },
};
