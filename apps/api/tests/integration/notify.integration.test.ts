import { NOTIFICATION_KIND, ORG_ROLE, type OrgRole } from "@haccp/shared";
import { eq } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { db } from "../../src/core/db/client.js";
import {
  notifications,
  organizationMemberLocations,
  organizationMemberships,
  organizations,
  users,
} from "../../src/core/db/schema/index.js";
import {
  MEMBERSHIP_STATUS,
  type MembershipStatus,
} from "../../src/core/db/schema/organization-memberships.js";
import { recipientRepository } from "../../src/modules/memberships/recipient.repository.js";
import {
  notificationService,
  type NotifyInput,
} from "../../src/modules/notifications/notification.service.js";
import { PG_ERROR, postgresErrorCode } from "./harness/db.js";
import { seedOrganization, type SeededOrg } from "./harness/fixtures.js";

type MemberOptions = {
  role?: OrgRole;
  status?: MembershipStatus;
  locationIds?: string[];
  removed?: boolean;
  userDeleted?: boolean;
};

describe("notify", () => {
  let org: SeededOrg;

  beforeEach(async () => {
    org = await seedOrganization(db, { slug: "notify" });
  });

  async function addMember({
    role = ORG_ROLE.EMPLOYEE,
    status = MEMBERSHIP_STATUS.ACTIVE,
    locationIds = [org.locations.main.id],
    removed = false,
    userDeleted = false,
  }: MemberOptions = {}): Promise<string> {
    const [user] = await db
      .insert(users)
      .values({
        firstName: "Mira",
        lastName: "Member",
        email: `member-${randomUUID()}@notify.test`,
        deletedAt: userDeleted ? new Date() : null,
      })
      .returning();
    const [membership] = await db
      .insert(organizationMemberships)
      .values({
        organizationId: org.organizationId,
        userId: user.id,
        role,
        status,
        deletedAt: removed ? new Date() : null,
      })
      .returning();
    if (locationIds.length > 0) {
      await db.insert(organizationMemberLocations).values(
        locationIds.map((locationId) => ({
          membershipId: membership.id,
          locationId,
          organizationId: org.organizationId,
        })),
      );
    }
    return membership.id;
  }

  const notify = (
    input: Partial<NotifyInput<"test">> & Pick<NotifyInput<"test">, "to">,
  ) =>
    db.transaction((tx) =>
      notificationService.notify(tx, {
        organizationId: org.organizationId,
        kind: NOTIFICATION_KIND.TEST,
        data: {},
        ...input,
      }),
    );

  const atMain = () => ({ locationId: org.locations.main.id });
  const atAnnex = () => ({ locationId: org.locations.annex.id });

  async function notified(): Promise<string[]> {
    const rows = await db
      .select({ membershipId: notifications.membershipId })
      .from(notifications);
    return rows.map((row) => row.membershipId).sort();
  }

  const ids = (...membershipIds: string[]) => membershipIds.sort();

  it("reaches the admins and the employees assigned to the location", async () => {
    await notify({ to: atMain() });
    expect(await notified()).toEqual(
      ids(org.admin.membershipId, org.employee.membershipId),
    );

    await db.delete(notifications);
    await notify({ to: atAnnex() });
    expect(await notified()).toEqual([org.admin.membershipId]);
  });

  it("says who each recipient is", async () => {
    const found = await recipientRepository.findActive(db, {
      organizationId: org.organizationId,
      membershipIds: [org.employee.membershipId],
    });

    expect(found).toEqual([
      {
        membershipId: org.employee.membershipId,
        userId: org.employee.userId,
        clerkUserId: org.employee.clerkUserId,
      },
    ]);
  });

  it("stores the location, the key and only the data the kind knows", async () => {
    await notify({
      to: { ...atMain(), membershipIds: [org.employee.membershipId] },
      data: {
        extra: "not part of the kind",
      } as unknown as NotifyInput<"test">["data"],
      dedupeKey: "key-1",
    });

    expect(await db.select().from(notifications)).toEqual([
      expect.objectContaining({
        organizationId: org.organizationId,
        membershipId: org.employee.membershipId,
        locationId: org.locations.main.id,
        kind: NOTIFICATION_KIND.TEST,
        data: {},
        dedupeKey: "key-1",
        createdAt: expect.any(Date),
        readAt: null,
      }),
    ]);
  });

  it("reaches only the named members", async () => {
    await notify({ to: { membershipIds: [org.employee.membershipId] } });

    expect(await notified()).toEqual([org.employee.membershipId]);
    const [row] = await db.select().from(notifications);
    expect(row.locationId).toBeNull();
  });

  it("reaches nobody when the list of members is empty", async () => {
    await notify({ to: { membershipIds: [] } });
    await notify({ to: { ...atMain(), membershipIds: [] } });

    expect(await notified()).toEqual([]);
  });

  it("leaves out a named member without access to the location", async () => {
    await notify({
      to: {
        ...atAnnex(),
        membershipIds: [org.admin.membershipId, org.employee.membershipId],
      },
    });

    expect(await notified()).toEqual([org.admin.membershipId]);
  });

  it("skips removed, draft and invited members", async () => {
    for (const role of [ORG_ROLE.ADMIN, ORG_ROLE.EMPLOYEE]) {
      await addMember({ role, removed: true });
      await addMember({ role, status: MEMBERSHIP_STATUS.DRAFT });
      await addMember({ role, status: MEMBERSHIP_STATUS.INVITED });
    }

    await notify({ to: atMain() });

    expect(await notified()).toEqual(
      ids(org.admin.membershipId, org.employee.membershipId),
    );
  });

  it("skips a member whose user is deleted", async () => {
    await addMember({ userDeleted: true });

    await notify({ to: atMain() });

    expect(await notified()).toEqual(
      ids(org.admin.membershipId, org.employee.membershipId),
    );
  });

  it("skips everyone in a deleted organization", async () => {
    await db
      .update(organizations)
      .set({ deletedAt: new Date() })
      .where(eq(organizations.id, org.organizationId));

    await notify({ to: atMain() });

    expect(await notified()).toEqual([]);
  });

  it("leaves out the excluded person", async () => {
    await notify({ to: atMain(), exceptUserId: org.admin.userId });

    expect(await notified()).toEqual([org.employee.membershipId]);
  });

  it("saves nothing when the surrounding transaction rolls back", async () => {
    await expect(
      db.transaction(async (tx) => {
        await notificationService.notify(tx, {
          organizationId: org.organizationId,
          kind: NOTIFICATION_KIND.TEST,
          data: {},
          to: atMain(),
        });
        expect(await tx.select().from(notifications)).toHaveLength(2);
        throw new Error("the feature failed");
      }),
    ).rejects.toThrow("the feature failed");

    expect(await notified()).toEqual([]);
  });

  it("saves one notification for the same key twice, per person", async () => {
    const to = { membershipIds: [org.employee.membershipId] };
    await notify({ to, dedupeKey: "reminder-1" });
    await notify({ to, dedupeKey: "reminder-1" });
    expect(await notified()).toEqual([org.employee.membershipId]);

    await notify({ to: atMain(), dedupeKey: "reminder-1" });

    expect(await notified()).toEqual(
      ids(org.admin.membershipId, org.employee.membershipId),
    );
  });

  it("keeps both when no key is given", async () => {
    const to = { membershipIds: [org.employee.membershipId] };
    await notify({ to });
    await notify({ to });

    expect(await notified()).toEqual([
      org.employee.membershipId,
      org.employee.membershipId,
    ]);
  });

  it("does nothing when nobody matches", async () => {
    await expect(
      notify({
        to: { membershipIds: [org.employee.membershipId] },
        exceptUserId: org.employee.userId,
      }),
    ).resolves.toBeUndefined();

    expect(await notified()).toEqual([]);
  });

  it("rejects data that doesn't fit the kind", async () => {
    const data = "nope" as unknown as NotifyInput<"test">["data"];

    await expect(notify({ to: atMain(), data })).rejects.toThrow(
      "expected object",
    );
    // Nobody to tell is no excuse: the caller's mistake shows either way.
    await expect(notify({ to: { membershipIds: [] }, data })).rejects.toThrow(
      "expected object",
    );

    expect(await notified()).toEqual([]);
  });

  it("never reaches a member of another organization, even by id", async () => {
    const other = await seedOrganization(db, { slug: "other" });
    const membershipIds = [
      org.admin.membershipId,
      other.admin.membershipId,
      other.employee.membershipId,
    ];

    await notify({ to: { membershipIds } });
    await notify({ to: { ...atMain(), membershipIds } });

    expect(await notified()).toEqual([
      org.admin.membershipId,
      org.admin.membershipId,
    ]);
  });

  it("cannot file a notification under another organization's location", async () => {
    const other = await seedOrganization(db, { slug: "other" });

    const error = await notify({
      to: { locationId: other.locations.main.id },
    }).catch((caught: unknown) => caught);

    expect(postgresErrorCode(error)).toBe(PG_ERROR.FOREIGN_KEY_VIOLATION);
    expect(await notified()).toEqual([]);
  });
});
