import { LIVE_EVENT, type TodayChanged } from "@haccp/shared";
import type { EffectTransaction } from "../../core/db/after-commit.js";
import { publishLiveTo } from "../../core/live/live.js";
import type { LocationScope } from "../../types.js";
import { recipientRepository } from "../memberships/recipient.repository.js";

/** Tells everyone with access to the location, once the save commits, to reload that day, or every day without one. */
export function publishTodayChanged(
  tx: EffectTransaction,
  { organizationId, locationId }: LocationScope,
  date?: string,
): void {
  const change: TodayChanged = { locationId, date };

  publishLiveTo(tx, LIVE_EVENT.TODAY, change, async (db) => {
    const recipients = await recipientRepository.findActive(db, {
      organizationId,
      locationId,
    });
    return recipients.map((recipient) => recipient.clerkUserId);
  });
}
