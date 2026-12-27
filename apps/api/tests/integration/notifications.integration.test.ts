import {
  LIVE_EVENT,
  liveTopic,
  NOTIFICATION_KIND,
  notificationListResponseSchema,
  notificationResponseSchema,
  type NotificationListResponse,
  currentInstant,
} from "@haccp/shared";
import { sql, type SQL } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { settleBackground } from "../../src/core/background.js";
import { db } from "../../src/core/db/client.js";
import {
  notifications,
  organizationMemberLocations,
  organizationMemberships,
  type NewNotification,
} from "../../src/core/db/schema/index.js";
import { MEMBERSHIP_STATUS } from "../../src/core/db/schema/organization-memberships.js";
import { seedOrganization, type SeededOrg } from "./harness/fixtures.js";
import {
  apiRequest,
  asAdmin,
  asEmployee,
  type Actor,
} from "./harness/request.js";
import { supabaseFake } from "./harness/supabase-fake.js";

const CRON_SECRET = process.env.CRON_SECRET ?? "test-cron-secret-integration";
const UNKNOWN_ID = "00000000-0000-4000-8000-000000000099";

const at = (time: string): SQL => sql`${time}::timestamptz`;
const daysAgo = (days: number): SQL =>
  sql`now() - make_interval(days => ${days})`;

type Row = Omit<
  Partial<NewNotification>,
  "createdAt" | "readAt" | "organizationId" | "membershipId"
> & { createdAt?: Temporal.Instant | SQL; readAt?: Temporal.Instant | SQL };

type Member = { org: SeededOrg; membershipId: string };

const adminOf = (org: SeededOrg): Member => ({
  org,
  membershipId: org.admin.membershipId,
});
const employeeOf = (org: SeededOrg): Member => ({
  org,
  membershipId: org.employee.membershipId,
});

async function seed(member: Member, rows: Row[]): Promise<string[]> {
  const inserted = await db
    .insert(notifications)
    .values(
      rows.map((row) => ({
        organizationId: member.org.organizationId,
        membershipId: member.membershipId,
        kind: NOTIFICATION_KIND.TEST,
        data: {},
        ...row,
      })),
    )
    .returning({ id: notifications.id });
  return inserted.map((row) => row.id);
}

async function seedOne(member: Member, row: Row = {}): Promise<string> {
  const [id] = await seed(member, [row]);
  return id;
}

/** As text, so microseconds survive the comparison. */
async function readTimes(): Promise<Record<string, string | null>> {
  const rows = await db
    .select({
      id: notifications.id,
      readAt: sql<string | null>`${notifications.readAt}::text`,
    })
    .from(notifications);
  return Object.fromEntries(rows.map((row) => [row.id, row.readAt]));
}

async function list(
  actor: Actor,
  cursor?: string,
): Promise<NotificationListResponse> {
  const query = cursor ? `?cursor=${cursor}` : "";
  const response = await apiRequest(`/notifications${query}`, { actor });
  expect(response.status).toBe(200);
  return notificationListResponseSchema.parse(await response.json());
}

const idsOf = (page: NotificationListResponse) =>
  page.items.map((item) => item.id);

const open = (actor: Actor, id: string) =>
  apiRequest(`/notifications/${id}`, { actor });

const markRead = (actor: Actor, id: string) =>
  apiRequest(`/notifications/${id}/read`, { method: "POST", actor });

const markAllRead = (actor: Actor, upTo: string) =>
  apiRequest("/notifications/read-all", {
    method: "POST",
    actor,
    body: JSON.stringify({ upTo }),
  });

describe("notifications API", () => {
  let org: SeededOrg;

  beforeEach(async () => {
    org = await seedOrganization(db, { slug: "inbox" });
  });

  it("lists newest first with the unread count", async () => {
    const [middle, oldest, newest] = await seed(employeeOf(org), [
      { createdAt: at("2026-12-02T10:00:00Z"), readAt: currentInstant() },
      { createdAt: at("2026-12-01T10:00:00Z") },
      {
        createdAt: at("2026-12-03T10:00:00Z"),
        locationId: org.locations.main.id,
      },
    ]);

    const page = await list(asEmployee(org));

    expect(idsOf(page)).toEqual([newest, middle, oldest]);
    expect(page.unreadCount).toBe(2);
    expect(page.nextCursor).toBeNull();
    expect(page.items[0]).toEqual({
      id: newest,
      kind: NOTIFICATION_KIND.TEST,
      data: {},
      locationId: org.locations.main.id,
      createdAt: "2026-12-03T10:00:00.000Z",
      readAt: null,
    });
    expect(page.items[1].readAt).not.toBeNull();
  });

  it("opens one", async () => {
    const id = await seedOne(employeeOf(org), {
      createdAt: at("2026-12-01T10:00:00Z"),
    });

    const response = await open(asEmployee(org), id);

    expect(response.status).toBe(200);
    expect(notificationResponseSchema.parse(await response.json())).toEqual({
      id,
      kind: NOTIFICATION_KIND.TEST,
      data: {},
      locationId: null,
      createdAt: "2026-12-01T10:00:00.000Z",
      readAt: null,
    });
  });

  it("pages without gaps or repeats when many share one creation time", async () => {
    // Microseconds on purpose: a cursor time rounded in JavaScript would skip rows.
    const createdAt = at("2026-12-01T10:00:00.123456Z");
    const seeded = await seed(
      employeeOf(org),
      Array.from({ length: 45 }, () => ({ createdAt })),
    );

    const first = await list(asEmployee(org));
    const second = await list(asEmployee(org), first.nextCursor!);
    const third = await list(asEmployee(org), second.nextCursor!);

    expect([first, second, third].map((page) => page.items.length)).toEqual([
      20, 20, 5,
    ]);
    expect(third.nextCursor).toBeNull();
    expect([first, second, third].flatMap(idsOf)).toEqual(
      seeded.sort().reverse(),
    );
    expect(second.unreadCount).toBe(45);
  });

  it("has no next page when the last one is exactly full", async () => {
    await seed(
      employeeOf(org),
      Array.from({ length: 40 }, () => ({})),
    );

    const first = await list(asEmployee(org));
    const second = await list(asEmployee(org), first.nextCursor!);

    expect(second.items).toHaveLength(20);
    expect(second.nextCursor).toBeNull();
  });

  it("lists only the current organization for someone in two", async () => {
    const other = await seedOrganization(db, { slug: "second" });
    const [membership] = await db
      .insert(organizationMemberships)
      .values({
        organizationId: other.organizationId,
        userId: org.employee.userId,
        role: org.employee.role,
        status: MEMBERSHIP_STATUS.ACTIVE,
      })
      .returning();
    await db.insert(organizationMemberLocations).values({
      membershipId: membership.id,
      locationId: other.locations.main.id,
      organizationId: other.organizationId,
    });
    const here = await seedOne(employeeOf(org));
    const there = await seedOne({ org: other, membershipId: membership.id });
    const inOther = { ...asEmployee(org), clerkOrgId: other.clerkOrgId };

    const herePage = await list(asEmployee(org));
    expect(idsOf(herePage)).toEqual([here]);
    expect(herePage.unreadCount).toBe(1);
    expect(idsOf(await list(inOther))).toEqual([there]);

    expect((await open(asEmployee(org), there)).status).toBe(404);
    expect((await markRead(asEmployee(org), there)).status).toBe(404);
    expect(idsOf(await list(asEmployee(org), there))).toEqual([]);
    expect((await markAllRead(asEmployee(org), there)).status).toBe(204);
    expect(await readTimes()).toEqual({ [here]: null, [there]: null });

    expect((await markAllRead(asEmployee(org), here)).status).toBe(204);
    expect((await readTimes())[there]).toBeNull();
  });

  it("refuses to read, open or mark another person's notification", async () => {
    const own = await seedOne(employeeOf(org), {
      createdAt: at("2026-12-01T10:00:00Z"),
    });
    const admins = await seedOne(adminOf(org), {
      createdAt: at("2026-12-02T10:00:00Z"),
    });

    const page = await list(asEmployee(org));
    expect(idsOf(page)).toEqual([own]);
    expect(page.unreadCount).toBe(1);

    expect((await open(asEmployee(org), admins)).status).toBe(404);
    expect((await markRead(asEmployee(org), admins)).status).toBe(404);
    expect((await readTimes())[admins]).toBeNull();

    // As a cursor it must not work even though an own row is older than it.
    for (const cursor of [admins, UNKNOWN_ID]) {
      const after = await list(asEmployee(org), cursor);
      expect(after.items).toEqual([]);
      expect(after.nextCursor).toBeNull();
    }
  });

  it("hides and doesn't count one from a location the person lost", async () => {
    const createdAt = (day: number) => at(`2026-12-0${day}T10:00:00Z`);
    const [everywhere, atAnnex, atMain] = await seed(employeeOf(org), [
      { createdAt: createdAt(1) },
      { createdAt: createdAt(2), locationId: org.locations.annex.id },
      { createdAt: createdAt(3), locationId: org.locations.main.id },
    ]);
    const admins = await seedOne(adminOf(org), {
      locationId: org.locations.annex.id,
    });
    expect(idsOf(await list(asEmployee(org)))).toEqual([atMain, everywhere]);

    const moved = await apiRequest(
      `/employees/${org.employee.membershipId}/locations`,
      {
        method: "PATCH",
        actor: asAdmin(org),
        body: JSON.stringify({ locationIds: [org.locations.annex.id] }),
      },
    );
    expect(moved.status).toBe(200);

    const page = await list(asEmployee(org));
    expect(idsOf(page)).toEqual([atAnnex, everywhere]);
    expect(page.unreadCount).toBe(2);
    expect((await open(asEmployee(org), atMain)).status).toBe(404);
    expect((await markRead(asEmployee(org), atMain)).status).toBe(404);
    // An admin reaches every location.
    expect(idsOf(await list(asAdmin(org)))).toEqual([admins]);

    // The hidden one still marks a position: it was the newest the person saw.
    expect(idsOf(await list(asEmployee(org), atMain))).toEqual([
      atAnnex,
      everywhere,
    ]);
    expect((await markAllRead(asEmployee(org), atMain)).status).toBe(204);
    const times = await readTimes();
    expect(times[atMain]).toBeNull();
    expect(times[atAnnex]).not.toBeNull();
    expect(times[everywhere]).not.toBeNull();
  });

  it("skips and doesn't count a kind the running code doesn't know", async () => {
    const [known, unknown] = await seed(employeeOf(org), [
      { createdAt: at("2026-12-01T10:00:00Z") },
      { createdAt: at("2026-12-02T10:00:00Z"), kind: "later_kind" },
    ]);

    const page = await list(asEmployee(org));
    expect(idsOf(page)).toEqual([known]);
    expect(page.unreadCount).toBe(1);
    expect((await open(asEmployee(org), unknown)).status).toBe(404);
    expect((await markRead(asEmployee(org), unknown)).status).toBe(404);

    expect((await markAllRead(asEmployee(org), unknown)).status).toBe(204);
    const times = await readTimes();
    expect(times[known]).not.toBeNull();
    expect(times[unknown]).toBeNull();
  });

  it("marks one as read, and keeps the first time when repeated", async () => {
    const [id, other] = await seed(employeeOf(org), [{}, {}]);

    expect((await markRead(asEmployee(org), id)).status).toBe(204);
    const first = await readTimes();
    expect(first[id]).not.toBeNull();
    expect(first[other]).toBeNull();
    expect((await list(asEmployee(org))).unreadCount).toBe(1);

    expect((await markRead(asEmployee(org), id)).status).toBe(204);
    expect(await readTimes()).toEqual(first);
  });

  it("marks all as read up to the given one and leaves a later arrival unread", async () => {
    // Within one millisecond, so only the database can tell them apart.
    const [older, seen, later] = await seed(employeeOf(org), [
      { createdAt: at("2026-12-01T10:00:00.123400Z") },
      { createdAt: at("2026-12-01T10:00:00.123456Z") },
      { createdAt: at("2026-12-01T10:00:00.123500Z") },
    ]);
    const alreadyRead = await seedOne(employeeOf(org), {
      createdAt: at("2026-11-01T10:00:00Z"),
      readAt: at("2026-11-02T10:00:00Z"),
    });
    const admins = await seedOne(adminOf(org), {
      createdAt: at("2026-11-01T10:00:00Z"),
    });
    const before = await readTimes();

    expect((await markAllRead(asEmployee(org), seen)).status).toBe(204);

    const times = await readTimes();
    expect(times[older]).not.toBeNull();
    expect(times[seen]).not.toBeNull();
    expect(times[later]).toBeNull();
    expect(times[admins]).toBeNull();
    expect(times[alreadyRead]).toBe(before[alreadyRead]);
    expect((await list(asEmployee(org))).unreadCount).toBe(1);
  });

  describe("tells the person's other devices", () => {
    /** What this request made us send, once everything after its commit is done. */
    async function pingsOf(request: Promise<Response>, status = 204) {
      supabaseFake.clearRequests();
      expect((await request).status).toBe(status);
      await settleBackground();
      return [...supabaseFake.requests];
    }

    const toEmployee = () => [
      [
        {
          topic: liveTopic(org.employee.clerkUserId),
          event: LIVE_EVENT.NOTIFICATIONS,
          payload: {},
          private: true,
        },
      ],
    ];

    it("when one is marked as read, but not when it already was", async () => {
      const id = await seedOne(employeeOf(org));

      expect(await pingsOf(markRead(asEmployee(org), id))).toEqual(
        toEmployee(),
      );
      expect(await pingsOf(markRead(asEmployee(org), id))).toEqual([]);
    });

    it("when all are marked as read, but not when none was unread", async () => {
      const [, newest] = await seed(employeeOf(org), [
        { createdAt: daysAgo(2) },
        { createdAt: daysAgo(1) },
      ]);

      expect(await pingsOf(markAllRead(asEmployee(org), newest))).toEqual(
        toEmployee(),
      );
      expect(await pingsOf(markAllRead(asEmployee(org), newest))).toEqual([]);
    });

    it("but nobody about one that isn't theirs", async () => {
      const admins = await seedOne(adminOf(org));

      expect(await pingsOf(markRead(asEmployee(org), admins), 404)).toEqual([]);
      expect(await pingsOf(markAllRead(asEmployee(org), admins))).toEqual([]);
    });
  });

  it("splits a shared creation time where the list does", async () => {
    const createdAt = at("2026-12-01T10:00:00.123456Z");
    await seed(employeeOf(org), [{ createdAt }, { createdAt }, { createdAt }]);
    const [top, middle, bottom] = idsOf(await list(asEmployee(org)));

    expect((await markAllRead(asEmployee(org), middle)).status).toBe(204);

    const times = await readTimes();
    expect(times[top]).toBeNull();
    expect(times[middle]).not.toBeNull();
    expect(times[bottom]).not.toBeNull();
  });

  it("ignores upTo from another person", async () => {
    await seed(employeeOf(org), [{ createdAt: daysAgo(2) }]);
    const admins = await seedOne(adminOf(org));
    const before = await readTimes();

    for (const upTo of [admins, UNKNOWN_ID]) {
      expect((await markAllRead(asEmployee(org), upTo)).status).toBe(204);
    }

    expect(await readTimes()).toEqual(before);
  });

  it("rejects malformed and missing ids", async () => {
    const actor = asEmployee(org);

    const responses = await Promise.all([
      apiRequest("/notifications?cursor=nope", { actor }),
      open(actor, "nope"),
      markRead(actor, "nope"),
      markAllRead(actor, "nope"),
      apiRequest("/notifications/read-all", {
        method: "POST",
        actor,
        body: "{}",
      }),
    ]);

    expect(responses.map((response) => response.status)).toEqual([
      400, 400, 400, 400, 400,
    ]);
  });

  it("refuses a request without a signed-in member", async () => {
    expect((await apiRequest("/notifications")).status).toBe(401);
  });
});

describe("notification cleanup", () => {
  let org: SeededOrg;

  beforeEach(async () => {
    org = await seedOrganization(db, { slug: "cleanup" });
  });

  const cleanup = (secret?: string) =>
    apiRequest("/internal/notifications/cleanup", {
      headers: secret ? { Authorization: `Bearer ${secret}` } : {},
    });

  const remaining = async () =>
    (await db.select({ id: notifications.id }).from(notifications))
      .map((row) => row.id)
      .sort();

  it("deletes notifications older than 90 days and keeps younger ones", async () => {
    await seed(employeeOf(org), [
      { createdAt: daysAgo(91) },
      { createdAt: daysAgo(400), readAt: currentInstant(), kind: "later_kind" },
    ]);
    await seedOne(adminOf(org), {
      createdAt: daysAgo(91),
      locationId: org.locations.annex.id,
    });
    const kept = [
      await seedOne(employeeOf(org), { createdAt: daysAgo(89) }),
      await seedOne(adminOf(org)),
    ];

    const response = await cleanup(CRON_SECRET);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ deleted: 3 });
    expect(await remaining()).toEqual(kept.sort());
  });

  it("refuses the cleanup without the cron secret", async () => {
    const id = await seedOne(employeeOf(org), { createdAt: daysAgo(91) });

    expect((await cleanup()).status).toBe(401);
    expect((await cleanup("wrong-secret")).status).toBe(401);
    const signedIn = await apiRequest("/internal/notifications/cleanup", {
      actor: asAdmin(org),
    });
    expect(signedIn.status).toBe(401);
    expect(await remaining()).toEqual([id]);
  });
});
