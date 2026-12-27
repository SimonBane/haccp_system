import { NOTIFICATION_KIND, currentInstant } from "@haccp/shared";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../src/core/db/client.js";
import {
  notifications,
  organizationMemberships,
  organizations,
  pushSubscriptions,
  users,
} from "../../src/core/db/schema/index.js";
import { MEMBERSHIP_STATUS } from "../../src/core/db/schema/organization-memberships.js";
import { sendTestNotification } from "../../src/scripts/test-notification/test-notification.js";
import { seedOrganization, type SeededOrg } from "./harness/fixtures.js";

const sendNotification = vi.hoisted(() => vi.fn());

vi.mock("web-push", async (importOriginal) => ({
  ...(await importOriginal<typeof import("web-push")>()),
  sendNotification,
}));

const PHONE = "https://fcm.googleapis.com/fcm/send/phone";

const savedNotifications = () =>
  db
    .select({
      membershipId: notifications.membershipId,
      kind: notifications.kind,
    })
    .from(notifications);

describe("sendTestNotification", () => {
  let org: SeededOrg;

  beforeEach(async () => {
    sendNotification.mockReset().mockResolvedValue({ statusCode: 201 });
    org = await seedOrganization(db, { slug: "test-push" });
  });

  const send = (email: string, clerkOrgId = org.clerkOrgId) =>
    sendTestNotification(db, { clerkOrgId, email });

  it("notifies the one member with that email, whatever its letter case", async () => {
    await db.insert(pushSubscriptions).values({
      userId: org.employee.userId,
      endpoint: PHONE,
      p256dh: "p256dh",
      auth: "auth",
      locale: "bg",
    });

    await expect(send(org.employee.email.toUpperCase())).resolves.toBe("sent");

    // Already pushed: the script closes the database next.
    expect(sendNotification).toHaveBeenCalledTimes(1);
    expect(await savedNotifications()).toEqual([
      {
        membershipId: org.employee.membershipId,
        kind: NOTIFICATION_KIND.TEST,
      },
    ]);
  });

  it("reports no_member for an unknown, removed or other organization's email", async () => {
    const other = await seedOrganization(db, { slug: "other" });

    await expect(send("nobody@example.test")).resolves.toBe("no_member");
    await expect(send(other.employee.email)).resolves.toBe("no_member");
    await expect(send(org.employee.email, "org_unknown")).resolves.toBe(
      "no_member",
    );

    await db
      .update(organizationMemberships)
      .set({ deletedAt: currentInstant() })
      .where(eq(organizationMemberships.id, org.employee.membershipId));
    await expect(send(org.employee.email)).resolves.toBe("no_member");

    expect(await savedNotifications()).toEqual([]);
  });

  it.each([
    [
      "isn't active yet",
      () =>
        db
          .update(organizationMemberships)
          .set({ status: MEMBERSHIP_STATUS.INVITED })
          .where(eq(organizationMemberships.id, org.employee.membershipId)),
    ],
    [
      "has a deleted account",
      () =>
        db
          .update(users)
          .set({ deletedAt: currentInstant() })
          .where(eq(users.id, org.employee.userId)),
    ],
    [
      "belongs to a deleted organization",
      () =>
        db
          .update(organizations)
          .set({ deletedAt: currentInstant() })
          .where(eq(organizations.id, org.organizationId)),
    ],
  ])("reports no_member for a member who %s", async (_, change) => {
    await change();

    await expect(send(org.employee.email)).resolves.toBe("no_member");
    expect(await savedNotifications()).toEqual([]);
  });
});
