import {
  API_ERROR_CODE,
  LIVE_EVENT,
  liveTopic,
  NOTIFICATION_KIND,
  ORG_ROLE,
  type OrgRole,
  currentInstant,
} from "@haccp/shared";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ZodError } from "zod";
import { settleBackground } from "../../src/core/background.js";
import { transactionWithEffects } from "../../src/core/db/after-commit.js";
import { db } from "../../src/core/db/client.js";
import {
  notifications,
  organizationMemberLocations,
  organizationMemberships,
  organizations,
  pushSubscriptions,
  users,
} from "../../src/core/db/schema/index.js";
import {
  MEMBERSHIP_STATUS,
  type MembershipStatus,
} from "../../src/core/db/schema/organization-memberships.js";
import { errorHandler } from "../../src/core/middleware/error-handler.js";
import { requestIdMiddleware } from "../../src/core/middleware/request-id.js";
import { recipientRepository } from "../../src/modules/memberships/recipient.repository.js";
import {
  notificationService,
  type NotifyInput,
} from "../../src/modules/notifications/notification.service.js";
import type { AppEnv } from "../../src/types.js";
import { PG_ERROR, postgresErrorCode } from "./harness/db.js";
import { seedOrganization, type SeededOrg } from "./harness/fixtures.js";
import { supabaseFake } from "./harness/supabase-fake.js";

const sendNotification = vi.hoisted(() => vi.fn());

vi.mock("web-push", async (importOriginal) => ({
  ...(await importOriginal<typeof import("web-push")>()),
  sendNotification,
}));

type MemberOptions = {
  id?: string;
  role?: OrgRole;
  status?: MembershipStatus;
  locationIds?: string[];
  removed?: boolean;
  userDeleted?: boolean;
};

describe("notify", () => {
  let org: SeededOrg;

  beforeEach(async () => {
    sendNotification.mockReset().mockResolvedValue({ statusCode: 201 });
    org = await seedOrganization(db, { slug: "notify" });
  });

  async function addMember({
    id,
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
        deletedAt: userDeleted ? currentInstant() : null,
      })
      .returning();
    const [membership] = await db
      .insert(organizationMemberships)
      .values({
        id,
        organizationId: org.organizationId,
        userId: user.id,
        role,
        status,
        deletedAt: removed ? currentInstant() : null,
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
    transactionWithEffects(db, (tx) =>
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

  it("lists the recipients by membership id", async () => {
    const membershipIds = [
      "ffffffff-0000-7000-8000-000000000003",
      "ffffffff-0000-7000-8000-000000000002",
      "ffffffff-0000-7000-8000-000000000001",
    ];
    for (const id of membershipIds) await addMember({ id });

    const found = await recipientRepository.findActive(db, {
      organizationId: org.organizationId,
      membershipIds,
    });

    expect(found.map((recipient) => recipient.membershipId)).toEqual(
      [...membershipIds].reverse(),
    );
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
        createdAt: expect.any(Temporal.Instant),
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

  // The typecheck is the test: never called.
  it("has no way to ask for the whole organization", () => {
    const calls = (organizationId: string) => [
      // @ts-expect-error no filter would mean everyone
      recipientRepository.findActive(db, { organizationId }),
      // @ts-expect-error an undefined location is no filter either
      recipientRepository.findActive(db, {
        organizationId,
        locationId: undefined,
      }),
    ];
    expect(calls).toBeTypeOf("function");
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
      .set({ deletedAt: currentInstant() })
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
      transactionWithEffects(db, async (tx) => {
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
    const rejection = {
      message: 'Notification data doesn\'t fit kind "test"',
      cause: expect.any(ZodError),
    };

    await expect(notify({ to: atMain(), data })).rejects.toMatchObject(
      rejection,
    );
    // Nobody to tell is no excuse: the caller's mistake shows either way.
    await expect(
      notify({ to: { membershipIds: [] }, data }),
    ).rejects.toMatchObject(rejection);

    expect(await notified()).toEqual([]);
  });

  it("answers 500, not 400, to data that doesn't fit the kind", async () => {
    const app = new Hono<AppEnv>();
    app.use("*", requestIdMiddleware);
    app.onError(errorHandler);
    app.post("/", async (c) => {
      await notify({
        to: atMain(),
        data: "nope" as unknown as NotifyInput<"test">["data"],
      });
      return c.body(null, 204);
    });

    const response = await app.request("/", { method: "POST" });

    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({
      error: API_ERROR_CODE.INTERNAL,
    });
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

  describe("live ping", () => {
    /** Each request's topics, once everything after the commit is done. */
    async function pinged(): Promise<string[][]> {
      await settleBackground();
      return supabaseFake.requests.map((messages) =>
        messages.map((message) => message.topic).sort(),
      );
    }

    const topics = (...members: { clerkUserId: string }[]) =>
      members.map(({ clerkUserId }) => liveTopic(clerkUserId)).sort();

    it("pings exactly the people it notified, after the commit", async () => {
      await transactionWithEffects(db, async (tx) => {
        await notificationService.notify(tx, {
          organizationId: org.organizationId,
          kind: NOTIFICATION_KIND.TEST,
          data: {},
          to: atMain(),
        });
        expect(supabaseFake.requests).toEqual([]);
      });

      // Neither of them has a device for pushes.
      expect(await pinged()).toEqual([topics(org.admin, org.employee)]);
      expect(supabaseFake.requests[0]).toEqual(
        expect.arrayContaining([
          {
            topic: liveTopic(org.employee.clerkUserId),
            event: LIVE_EVENT.NOTIFICATIONS,
            payload: {},
            private: true,
          },
        ]),
      );
    });

    it("sends one request for all of a transaction's notifications", async () => {
      const toEmployee = { membershipIds: [org.employee.membershipId] };

      await transactionWithEffects(db, async (tx) => {
        for (const to of [atMain(), toEmployee, atMain()]) {
          await notificationService.notify(tx, {
            organizationId: org.organizationId,
            kind: NOTIFICATION_KIND.TEST,
            data: {},
            to,
          });
        }
      });

      expect(await pinged()).toEqual([topics(org.admin, org.employee)]);
    });

    it("doesn't ping for a repeated key or after a rollback", async () => {
      const to = { membershipIds: [org.employee.membershipId] };
      await notify({ to, dedupeKey: "reminder-1" });
      await notify({ to, dedupeKey: "reminder-1" });
      expect(await pinged()).toEqual([topics(org.employee)]);

      // Only the admin doesn't have this one yet.
      supabaseFake.clearRequests();
      await notify({ to: atMain(), dedupeKey: "reminder-1" });
      expect(await pinged()).toEqual([topics(org.admin)]);

      supabaseFake.clearRequests();
      await expect(
        transactionWithEffects(db, async (tx) => {
          await notificationService.notify(tx, {
            organizationId: org.organizationId,
            kind: NOTIFICATION_KIND.TEST,
            data: {},
            to: atMain(),
          });
          throw new Error("the feature failed");
        }),
      ).rejects.toThrow("the feature failed");
      expect(await pinged()).toEqual([]);
    });

    it("pushes without waiting for a ping that hangs", async () => {
      await db.insert(pushSubscriptions).values({
        userId: org.employee.userId,
        endpoint: "https://fcm.googleapis.com/fcm/send/phone",
        p256dh: "p256dh",
        auth: "auth",
        locale: "bg",
      });
      const release = supabaseFake.hold();

      try {
        await notify({ to: atMain() });

        await vi.waitFor(() => expect(sendNotification).toHaveBeenCalled());
      } finally {
        release();
      }
      await settleBackground();
    });
  });
});
