import { NOTIFICATION_KIND } from "@haccp/shared";
import { settleBackground } from "../../core/background.js";
import { transactionWithEffects } from "../../core/db/after-commit.js";
import type { Db } from "../../core/db/client.js";
import { employeeRepository } from "../../modules/employees/employee.repository.js";
import { recipientRepository } from "../../modules/memberships/recipient.repository.js";
import { notificationService } from "../../modules/notifications/notification.service.js";
import { organizationRepository } from "../../modules/organizations/organization.repository.js";

export async function sendTestNotification(
  db: Db,
  { clerkOrgId, email }: { clerkOrgId: string; email: string },
): Promise<"sent" | "no_member"> {
  const organization = await organizationRepository.findAnyByClerkOrgId(
    db,
    clerkOrgId,
  );
  if (!organization) return "no_member";

  const found = await employeeRepository.findMembershipContextByEmail(
    db,
    organization.id,
    email,
  );
  if (!found) return "no_member";

  const result = await transactionWithEffects(db, async (tx) => {
    // The lookups above also find removed rows; this is what says who can be notified.
    const [recipient] = await recipientRepository.findActive(tx, {
      organizationId: organization.id,
      membershipIds: [found.membership.id],
    });
    if (!recipient) return "no_member";

    await notificationService.notify(tx, {
      organizationId: organization.id,
      kind: NOTIFICATION_KIND.TEST,
      data: {},
      to: { membershipIds: [recipient.membershipId] },
    });
    return "sent";
  });

  // The push runs after the commit, and the caller closes the database next.
  await settleBackground();
  return result;
}
