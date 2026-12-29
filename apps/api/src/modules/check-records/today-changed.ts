import { LIVE_EVENT, type TodayChanged } from "@haccp/shared";
import {
  afterCommit,
  type EffectTransaction,
} from "../../core/db/after-commit.js";
import type { Db } from "../../core/db/client.js";
import { isLiveConfigured, sendLive } from "../../core/live/live.js";
import { recipientRepository } from "../memberships/recipient.repository.js";

/** Tells everyone with access to the location, once the save commits, to reload that day. */
export function publishTodayChanged(
  tx: EffectTransaction,
  db: Db,
  { organizationId, ...change }: TodayChanged & { organizationId: string },
): void {
  afterCommit(tx, "publish today changed", async () => {
    if (!isLiveConfigured()) return;
    // Outside the transaction, so it can't delay or fail the save.
    const recipients = await recipientRepository.findActive(db, {
      organizationId,
      locationId: change.locationId,
    });
    await sendLive(
      LIVE_EVENT.TODAY,
      recipients.map((recipient) => recipient.clerkUserId),
      change,
    );
  });
}
