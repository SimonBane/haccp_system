import { NOTIFICATION_KIND, currentInstant } from "@haccp/shared";
import { flushReports, reportTaskError } from "../../core/background.js";
import { transactionWithEffects } from "../../core/db/after-commit.js";
import type { Db } from "../../core/db/client.js";
import { logger } from "../../lib/logger.js";
import { notificationService } from "../notifications/notification.service.js";
import {
  dueReminderRepository,
  type DueReminderRow,
} from "./due-reminder.repository.js";

const TASK = "notify due reminders";
/** How late a reminder may still go out, after the job was down. */
const CATCH_UP_MS = 15 * 60_000;

/** Checks at the same place and time, with the same offset, share one notification. */
type DueGroup = Omit<DueReminderRow, "checkName"> & { checkNames: string[] };

function groupDue(rows: DueReminderRow[]): Map<string, DueGroup> {
  const groups = new Map<string, DueGroup>();
  for (const { checkName, ...slot } of rows) {
    const key = [
      NOTIFICATION_KIND.CHECK_REMINDER,
      slot.locationId,
      slot.occurrenceDate,
      slot.scheduledTime,
      slot.offsetMinutes,
    ].join(":");
    const group = groups.get(key) ?? { ...slot, checkNames: [] };
    group.checkNames.push(checkName);
    groups.set(key, group);
  }
  return groups;
}

export const dueReminderService = {
  /** Safe to run again: each person gets a group once. Never rejects, so the job goes on to send. */
  async notifyDue(db: Db, now = currentInstant()): Promise<void> {
    let reported = false;
    const attempt = async (
      work: () => Promise<void>,
      ids: Record<string, string> = {},
    ): Promise<void> => {
      try {
        await work();
      } catch (err) {
        logger.error({ err, ...ids }, "Due reminders failed");
        reportTaskError(TASK, err, ids);
        reported = true;
      }
    };

    const notifyIn = async (timeZone: string): Promise<void> => {
      const rows = await dueReminderRepository.findDue(db, {
        timeZone,
        after: now.subtract({ milliseconds: CATCH_UP_MS }),
        until: now,
      });
      for (const [dedupeKey, group] of groupDue(rows)) {
        const { organizationId, locationId, scheduledTime, checkNames } = group;
        await attempt(
          () =>
            transactionWithEffects(db, (tx) =>
              notificationService.notify(tx, {
                organizationId,
                kind: NOTIFICATION_KIND.CHECK_REMINDER,
                data: {
                  scheduledTime,
                  checkNames: checkNames.sort((a, b) => a.localeCompare(b)),
                },
                to: { locationId },
                dedupeKey,
              }),
            ),
          { locationId },
        );
      }
    };

    await attempt(async () => {
      // One query each, so a time zone the database refuses fails alone.
      for (const timeZone of await dueReminderRepository.findTimeZones(db)) {
        await attempt(() => notifyIn(timeZone), { timeZone });
      }
    });
    if (reported) await flushReports();
  },
};
