import { LIVE_EVENT, type TodayChanged } from "@haccp/shared";
import type { EffectTransaction } from "../../core/db/after-commit.js";
import type { CheckRecord } from "../../core/db/schema/index.js";
import { publishLiveTo } from "../../core/live/live.js";
import { recipientRepository } from "../memberships/recipient.repository.js";

/** Tells everyone with access to the location, once the save commits, to reload that day. */
export function publishTodayChanged(
  tx: EffectTransaction,
  organizationId: string,
  { locationId, entryDate }: CheckRecord,
): void {
  const change: TodayChanged = { locationId, date: entryDate };

  publishLiveTo(tx, LIVE_EVENT.TODAY, change, async (db) => {
    const recipients = await recipientRepository.findActive(db, {
      organizationId,
      locationId,
    });
    return recipients.map((recipient) => recipient.clerkUserId);
  });
}
