import {
  DEFAULT_NOTIFICATION_SETTINGS,
  NOTIFICATION_KIND,
  ORG_ROLE,
  renderNotification,
  type AppLocale,
  type NotificationKind,
  type PushPayload,
  currentInstant,
} from "@haccp/shared";
import { setTimeout } from "node:timers/promises";
import { asc, eq, sql, type SQL } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WebPushError } from "web-push";
import { settleBackground } from "../../src/core/background.js";
import { transactionWithEffects } from "../../src/core/db/after-commit.js";
import { db } from "../../src/core/db/client.js";
import {
  checks,
  checkSchedules,
  checkVersions,
  locations,
  notificationDeliveries,
  notifications,
  notificationSettings,
  notificationWorkingHours,
  organizationMemberLocations,
  organizationMemberships,
  organizations,
  pushSubscriptions,
  type NewNotification,
  type NewNotificationDelivery,
} from "../../src/core/db/schema/index.js";
import { MEMBERSHIP_STATUS } from "../../src/core/db/schema/organization-memberships.js";
import { env } from "../../src/env.js";
import { logger } from "../../src/lib/logger.js";
import { deliveryRepository } from "../../src/modules/notifications/delivery.repository.js";
import {
  deliveryService,
  type DeliverySummary,
} from "../../src/modules/notifications/delivery.service.js";
import {
  notificationService,
  type NotifyInput,
} from "../../src/modules/notifications/notification.service.js";
import {
  decidePush,
  type PushContext,
} from "../../src/modules/notifications/push-decision.js";
import { someoneWaitsForALock } from "./harness/db.js";
import { seedOrganization, type SeededOrg } from "./harness/fixtures.js";
import { apiRequest, asAdmin, asEmployee } from "./harness/request.js";

const sendNotification = vi.hoisted(() => vi.fn());

vi.mock("web-push", async (importOriginal) => ({
  ...(await importOriginal<typeof import("web-push")>()),
  sendNotification,
}));

const sentry = vi.hoisted(() => ({
  enabled: false,
  captureException: vi.fn(),
  flush: vi.fn<(timeout?: number) => Promise<boolean>>(),
}));

vi.mock("@haccp/shared", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@haccp/shared")>();
  return { ...actual, renderNotification: vi.fn(actual.renderNotification) };
});
vi.mock("../../src/lib/sentry.js", () => ({
  isSentryEnabled: () => sentry.enabled,
}));
vi.mock("@sentry/hono/node", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@sentry/hono/node")>()),
  captureException: sentry.captureException,
  flush: sentry.flush,
}));

const CRON_SECRET = process.env.CRON_SECRET ?? "test-cron-secret-integration";
const PHONE = "https://fcm.googleapis.com/fcm/send/phone";
const LAPTOP = "https://web.push.apple.com/laptop";
const TABLET = "https://updates.push.services.mozilla.com/wpush/tablet";

const MINUTE = 60_000;
const NOTHING = { sent: 0, failed: 0, retried: 0, postponed: 0 };

const minutesAgo = (minutes: number): SQL =>
  sql`now() - make_interval(secs => ${minutes * 60})`;

type Call = [
  { endpoint: string },
  string,
  { TTL: number; topic: string } & Record<string, unknown>,
];

const calls = () => sendNotification.mock.calls as Call[];
const calledEndpoints = () => calls().map(([device]) => device.endpoint);

function refusal(statusCode: number, headers: Record<string, string> = {}) {
  return new WebPushError("refused", statusCode, headers, "", PHONE);
}

/** Only this device's push service refuses. */
function refuse(endpoint: string, error: Error) {
  sendNotification.mockImplementation((device: { endpoint: string }) =>
    device.endpoint === endpoint
      ? Promise.reject(error)
      : Promise.resolve({ statusCode: 201 }),
  );
}

async function addDevice(
  userId: string,
  endpoint: string,
  locale: AppLocale = "bg",
): Promise<string> {
  const [row] = await db
    .insert(pushSubscriptions)
    .values({ userId, endpoint, p256dh: "p256dh", auth: "auth", locale })
    .returning({ id: pushSubscriptions.id });
  return row.id;
}

type DeliveryRow = {
  endpoint: string;
  attempts: number;
  nextAttemptAt: Temporal.Instant;
  sentAt: Temporal.Instant | null;
  failedAt: Temporal.Instant | null;
};

const deliveries = (): Promise<DeliveryRow[]> =>
  db
    .select({
      endpoint: pushSubscriptions.endpoint,
      attempts: notificationDeliveries.attempts,
      nextAttemptAt: notificationDeliveries.nextAttemptAt,
      sentAt: notificationDeliveries.sentAt,
      failedAt: notificationDeliveries.failedAt,
    })
    .from(notificationDeliveries)
    .innerJoin(
      pushSubscriptions,
      eq(notificationDeliveries.pushSubscriptionId, pushSubscriptions.id),
    )
    .orderBy(asc(pushSubscriptions.endpoint));

async function deliveryTo(endpoint: string): Promise<DeliveryRow> {
  const found = (await deliveries()).find((row) => row.endpoint === endpoint);
  if (!found) throw new Error(`no delivery to ${endpoint}`);
  return found;
}

/** Moves the clock for every waiting delivery instead of waiting. */
async function letTimePass(minutes: number): Promise<void> {
  // A second more, because the database's clock can be behind the one that set the time.
  const seconds = minutes * 60 + 1;
  await db.update(notificationDeliveries).set({
    nextAttemptAt: sql`${notificationDeliveries.nextAttemptAt} - make_interval(secs => ${seconds})`,
  });
}

function expectMinutesFromNow(at: Temporal.Instant, minutes: number) {
  const seconds =
    (at.epochMilliseconds - currentInstant().epochMilliseconds) / 1000;
  expect(seconds).toBeGreaterThan(minutes * 60 - 10);
  expect(seconds).toBeLessThanOrEqual(minutes * 60 + 1);
}

describe("notification deliveries", () => {
  let org: SeededOrg;

  beforeEach(async () => {
    sendNotification.mockReset().mockResolvedValue({ statusCode: 201 });
    org = await seedOrganization(db, { slug: "deliveries" });
    sentry.enabled = true;
    sentry.captureException.mockReset();
    sentry.flush.mockReset().mockResolvedValue(true);
  });

  afterEach(async () => {
    await settleBackground();
    sentry.enabled = false;
    // Back to the real one.
    vi.mocked(renderNotification).mockReset();
    vi.restoreAllMocks();
  });

  const testForEmployee = (): NotifyInput<"test"> => ({
    organizationId: org.organizationId,
    kind: NOTIFICATION_KIND.TEST,
    data: {},
    to: { membershipIds: [org.employee.membershipId] },
  });

  async function notify(
    input: Partial<NotifyInput<"test">> = {},
  ): Promise<void> {
    await transactionWithEffects(db, (tx) =>
      notificationService.notify(tx, { ...testForEmployee(), ...input }),
    );
    await settleBackground();
  }

  /** A notification for the employee that nobody has started to send. */
  async function waiting(
    deviceIds: string[],
    {
      delivery,
      ...notification
    }: Omit<Partial<NewNotification>, "createdAt"> & {
      createdAt?: SQL;
      delivery?: Partial<NewNotificationDelivery>;
    } = {},
  ): Promise<string> {
    const [{ id }] = await db
      .insert(notifications)
      .values({
        organizationId: org.organizationId,
        membershipId: org.employee.membershipId,
        kind: NOTIFICATION_KIND.TEST,
        data: {},
        ...notification,
      })
      .returning({ id: notifications.id });
    await db.insert(notificationDeliveries).values(
      deviceIds.map((pushSubscriptionId) => ({
        notificationId: id,
        pushSubscriptionId,
        ...delivery,
      })),
    );
    return id;
  }

  /** The ids by which a log line or a report names the one delivery. */
  async function idsOf(notificationId: string) {
    const [{ id }] = await db
      .select({ id: notificationDeliveries.id })
      .from(notificationDeliveries)
      .where(eq(notificationDeliveries.notificationId, notificationId));
    return { notificationId, deliveryId: id };
  }

  const addEmployeeDevices = (count: number) =>
    Promise.all(
      Array.from({ length: count }, (_, index) =>
        addDevice(org.employee.userId, `${PHONE}-${index}`),
      ),
    );

  it("pushes to every device of every recipient, each in its language, right after the commit", async () => {
    const other = await seedOrganization(db, { slug: "other" });
    await addDevice(other.admin.userId, `${PHONE}-of-someone-else`);
    await addDevice(org.admin.userId, TABLET, "bg");
    await addDevice(org.employee.userId, PHONE, "en");
    await addDevice(org.employee.userId, LAPTOP, "bg");

    await notify({ to: { locationId: org.locations.main.id } });

    const saved = await db.select().from(notifications);
    const idFor = (membershipId: string) =>
      saved.find((row) => row.membershipId === membershipId)?.id;
    const pushes = calls().map(([device, payload, options]) => {
      const { title, tag } = JSON.parse(payload) as {
        title: string;
        tag: string;
      };
      expect(options.TTL).toBeGreaterThan(3590);
      expect(options.TTL).toBeLessThanOrEqual(3600);
      return [device.endpoint, title, tag];
    });
    expect(pushes.sort()).toEqual([
      [PHONE, "Test notification", idFor(org.employee.membershipId)],
      [TABLET, "Тестово известие", idFor(org.admin.membershipId)],
      [LAPTOP, "Тестово известие", idFor(org.employee.membershipId)],
    ]);
    expect(await deliveries()).toEqual(
      [PHONE, TABLET, LAPTOP].map((endpoint): unknown =>
        expect.objectContaining({
          endpoint,
          attempts: 1,
          sentAt: expect.any(Temporal.Instant),
          failedAt: null,
        }),
      ),
    );
  });

  describe("names the location", () => {
    const text = "Notifications work on this device.";

    async function bodyFor(
      person: SeededOrg["admin"],
      to: NotifyInput<"test">["to"] = { locationId: org.locations.main.id },
    ): Promise<string> {
      await addDevice(person.userId, PHONE, "en");
      await notify({ to });
      expect(sendNotification).toHaveBeenCalledOnce();
      return (JSON.parse(calls()[0][1]) as PushPayload).body;
    }

    it("for an admin of several", async () => {
      expect(await bodyFor(org.admin)).toBe(`Main site · ${text}`);
    });

    it("for an employee of several", async () => {
      await db.insert(organizationMemberLocations).values({
        membershipId: org.employee.membershipId,
        locationId: org.locations.annex.id,
        organizationId: org.organizationId,
      });

      expect(await bodyFor(org.employee)).toBe(`Main site · ${text}`);
    });

    it("not for an employee of one", async () => {
      expect(await bodyFor(org.employee)).toBe(text);
    });

    it("not when there is only one, though another organization has more", async () => {
      await seedOrganization(db, { slug: "other" });
      const atAnnex = org.locations.annex.id;
      await db
        .delete(checkSchedules)
        .where(eq(checkSchedules.locationId, atAnnex));
      await db
        .delete(checkVersions)
        .where(eq(checkVersions.locationId, atAnnex));
      await db.delete(checks).where(eq(checks.locationId, atAnnex));
      await db.delete(locations).where(eq(locations.id, atAnnex));

      expect(await bodyFor(org.admin)).toBe(text);
    });

    it("not when the organization has the setting off", async () => {
      await db
        .update(organizations)
        .set({ multipleLocationsEnabled: false })
        .where(eq(organizations.id, org.organizationId));

      expect(await bodyFor(org.admin)).toBe(text);
    });

    it("not when the notification has none", async () => {
      expect(
        await bodyFor(org.admin, { membershipIds: [org.admin.membershipId] }),
      ).toBe(text);
    });
  });

  it("doesn't push when the transaction rolls back", async () => {
    await addDevice(org.employee.userId, PHONE);

    await expect(
      transactionWithEffects(db, async (tx) => {
        await notificationService.notify(tx, testForEmployee());
        expect(await tx.select().from(notificationDeliveries)).toHaveLength(1);
        throw new Error("the feature failed");
      }),
    ).rejects.toThrow("the feature failed");
    await settleBackground();

    expect(sendNotification).not.toHaveBeenCalled();
    expect(await deliveries()).toEqual([]);
  });

  it("doesn't push again for a key the person already has", async () => {
    await addDevice(org.employee.userId, PHONE);

    await notify({ dedupeKey: "reminder-1" });
    await notify({ dedupeKey: "reminder-1" });

    expect(calledEndpoints()).toEqual([PHONE]);
    expect(await deliveries()).toHaveLength(1);
  });

  it("saves the notification when a device is removed at the same moment", async () => {
    await addDevice(org.employee.userId, PHONE);
    await addDevice(org.employee.userId, LAPTOP);
    let removed!: () => void;
    let commit!: () => void;
    const isRemoved = new Promise<void>((resolve) => (removed = resolve));
    const mayCommit = new Promise<void>((resolve) => (commit = resolve));
    const removal = db.transaction(async (tx) => {
      await tx
        .delete(pushSubscriptions)
        .where(eq(pushSubscriptions.endpoint, PHONE));
      removed();
      await mayCommit;
    });
    await isRemoved;

    const notified = notify();
    try {
      await vi.waitFor(async () =>
        expect(await someoneWaitsForALock(db)).toBe(true),
      );
    } finally {
      commit();
      await removal;
    }
    await notified;

    expect(await db.select().from(notifications)).toHaveLength(1);
    expect(calledEndpoints()).toEqual([LAPTOP]);
  });

  it("never sends one delivery twice with two senders at once", async () => {
    await waiting(await addEmployeeDevices(45));

    // Pauses each taking after its snapshot, so both choose from the same rows.
    await db.execute(sql`create function pause() returns trigger language plpgsql
      as $$ begin perform pg_sleep(0.1); return null; end $$`);
    await db.execute(sql`create trigger pause
      before update of next_attempt_at on notification_deliveries
      execute function pause()`);
    let summaries: DeliverySummary[];
    try {
      summaries = await Promise.all([
        deliveryService.sendDue(db),
        deliveryService.sendDue(db),
      ]);
    } finally {
      await db.execute(sql`drop function pause cascade`);
    }

    expect(calls()).toHaveLength(45);
    expect(new Set(calledEndpoints()).size).toBe(45);
    expect(summaries[0].sent + summaries[1].sent).toBe(45);
  });

  /** Counts pushes underway, each taking a moment. */
  function countInFlight() {
    const seen = { now: 0, most: 0 };
    sendNotification.mockImplementation(async () => {
      seen.now += 1;
      seen.most = Math.max(seen.most, seen.now);
      await setTimeout(10);
      seen.now -= 1;
      return { statusCode: 201 };
    });
    return seen;
  }

  it.each([
    ["one transaction", 1, 75],
    ["several transactions at once", 15, 5],
  ])(
    "sends 20 at a time however often notify is called in %s",
    async (_, transactions, callsInEach) => {
      await addEmployeeDevices(4);
      const inFlight = countInFlight();

      await Promise.all(
        Array.from({ length: transactions }, () =>
          transactionWithEffects(db, async (tx) => {
            for (let call = 0; call < callsInEach; call += 1) {
              await notificationService.notify(tx, testForEmployee());
            }
          }),
        ),
      );
      await settleBackground();

      expect(inFlight.most).toBe(20);
      const pushed = calls().map(([device, , { topic }]) => [
        device.endpoint,
        topic,
      ]);
      expect(pushed).toHaveLength(300);
      expect(new Set(pushed.map(String)).size).toBe(300);
      const rows = await deliveries();
      expect(rows).toHaveLength(300);
      expect(rows.every((row) => row.sentAt && row.attempts === 1)).toBe(true);
    },
  );

  it("starts no new batch of 20 after 40 seconds", async () => {
    await waiting(await addEmployeeDevices(45));
    const start = performance.now();
    const clock = vi.spyOn(performance, "now");
    sendNotification.mockImplementation(() => {
      // The 20th push brings the clock to 39 seconds, the 40th past the limit.
      clock.mockReturnValue(start + (calls().length <= 20 ? 39_000 : 41_000));
      return Promise.resolve({ statusCode: 201 });
    });

    const summary = await deliveryService.sendDue(db);

    expect(summary).toEqual({ ...NOTHING, sent: 40 });
    expect(calls()).toHaveLength(40);
  });

  it("holds no transaction and no lock while it talks to the push service", async () => {
    // One only: another's result being recorded would hold a lock for a moment.
    await waiting([await addDevice(org.employee.userId, PHONE)]);
    const open: unknown[] = [];
    sendNotification.mockImplementation(async () => {
      open.push(
        ...(await db.execute(
          sql`select query from pg_stat_activity
            where datname = current_database() and state like 'idle in transaction%'`,
        )),
      );
      await db
        .select({ id: notificationDeliveries.id })
        .from(notificationDeliveries)
        .where(sql`${notificationDeliveries.sentAt} is null`)
        .for("share", { noWait: true });
      return { statusCode: 201 };
    });

    await expect(deliveryService.sendDue(db)).resolves.toMatchObject({
      sent: 1,
    });

    expect(open).toEqual([]);
  });

  it("takes a delivery again a minute after its sender died", async () => {
    await waiting([await addDevice(org.employee.userId, PHONE)]);
    expect(await deliveryRepository.takeDue(db, 20)).toHaveLength(1);

    await expect(deliveryService.sendDue(db)).resolves.toEqual(NOTHING);
    expectMinutesFromNow((await deliveryTo(PHONE)).nextAttemptAt, 1);
    expect(sendNotification).not.toHaveBeenCalled();

    await letTimePass(1);
    await expect(deliveryService.sendDue(db)).resolves.toEqual({
      ...NOTHING,
      sent: 1,
    });
    expect(calledEndpoints()).toEqual([PHONE]);
  });

  it("deletes the device when it is gone, and keeps the notification", async () => {
    const info = vi.spyOn(logger, "info");
    const notificationId = await waiting([
      await addDevice(org.employee.userId, PHONE),
      await addDevice(org.employee.userId, LAPTOP),
    ]);
    refuse(PHONE, refusal(410));

    const summary = await deliveryService.sendDue(db);

    expect(summary).toEqual({ ...NOTHING, sent: 1, failed: 1 });
    const devices = await db.select().from(pushSubscriptions);
    expect(devices.map((device) => device.endpoint)).toEqual([LAPTOP]);
    expect(await deliveries()).toHaveLength(1);
    expect(await db.select().from(notifications)).toHaveLength(1);
    expect(info).toHaveBeenCalledExactlyOnceWith(
      { notificationId, deliveryId: expect.any(String) },
      "Device is gone",
    );
    expect(sentry.captureException).not.toHaveBeenCalled();
  });

  it("tries again later after a failure, only on the device that failed", async () => {
    const warn = vi.spyOn(logger, "warn");
    await addDevice(org.employee.userId, PHONE);
    await addDevice(org.employee.userId, LAPTOP);
    refuse(PHONE, refusal(500));

    await notify();

    const failed = await deliveryTo(PHONE);
    expect(failed).toMatchObject({ attempts: 1, sentAt: null, failedAt: null });
    expectMinutesFromNow(failed.nextAttemptAt, 1);
    const [row] = await db
      .select()
      .from(notificationDeliveries)
      .where(sql`${notificationDeliveries.sentAt} is null`);
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      {
        err: expect.any(Error),
        notificationId: row.notificationId,
        deliveryId: row.id,
      },
      expect.any(String),
    );

    sendNotification.mockReset().mockResolvedValue({ statusCode: 201 });
    await expect(deliveryService.sendDue(db)).resolves.toEqual(NOTHING);
    await letTimePass(1);
    await expect(deliveryService.sendDue(db)).resolves.toEqual({
      ...NOTHING,
      sent: 1,
    });
    expect(calledEndpoints()).toEqual([PHONE]);
    expect(await deliveryTo(PHONE)).toMatchObject({
      attempts: 2,
      sentAt: expect.any(Temporal.Instant),
      failedAt: null,
    });
  });

  it("waits as long as the push service asks", async () => {
    await waiting([await addDevice(org.employee.userId, PHONE)]);
    refuse(PHONE, refusal(429, { "retry-after": "600" }));

    const summary = await deliveryService.sendDue(db);

    expect(summary).toEqual({ ...NOTHING, retried: 1 });
    expectMinutesFromNow((await deliveryTo(PHONE)).nextAttemptAt, 10);
  });

  it("keeps its own gap when the push service asks for less", async () => {
    await waiting([await addDevice(org.employee.userId, PHONE)]);
    refuse(PHONE, refusal(429, { "retry-after": "5" }));

    await deliveryService.sendDue(db);

    expectMinutesFromNow((await deliveryTo(PHONE)).nextAttemptAt, 1);
  });

  it("gives up after five attempts, and reports it once", async () => {
    const warn = vi.spyOn(logger, "warn");
    const ids = await idsOf(
      await waiting([await addDevice(org.employee.userId, PHONE)]),
    );
    refuse(PHONE, refusal(500));

    for (const [index, minutes] of [1, 2, 5, 15].entries()) {
      await expect(deliveryService.sendDue(db)).resolves.toEqual({
        ...NOTHING,
        retried: 1,
      });
      const row = await deliveryTo(PHONE);
      expect(row).toMatchObject({ attempts: index + 1, failedAt: null });
      expectMinutesFromNow(row.nextAttemptAt, minutes);
      await letTimePass(minutes);
    }
    expect(sentry.captureException).not.toHaveBeenCalled();
    await expect(deliveryService.sendDue(db)).resolves.toEqual({
      ...NOTHING,
      failed: 1,
    });
    expect(await deliveryTo(PHONE)).toMatchObject({
      attempts: 5,
      sentAt: null,
      failedAt: expect.any(Temporal.Instant),
    });

    await letTimePass(60);
    await expect(deliveryService.sendDue(db)).resolves.toEqual(NOTHING);
    expect(calls()).toHaveLength(5);
    expect(warn).toHaveBeenCalledWith(
      { ...ids, reason: "attempts used up" },
      "Delivery given up",
    );
    expect(sentry.captureException).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        message: "Push to fcm.googleapis.com failed: status 500",
      }),
      { tags: { background_task: "send notifications" }, extra: ids },
    );
    expect(sentry.flush).toHaveBeenCalledOnce();
  });

  it("holds the run until Sentry has its reports", async () => {
    await waiting([await addDevice(org.employee.userId, PHONE)], {
      createdAt: minutesAgo(59.5),
    });
    refuse(PHONE, refusal(403));
    let flushed!: (sent: boolean) => void;
    sentry.flush.mockReturnValue(
      new Promise((resolve) => {
        flushed = resolve;
      }),
    );
    let ended = false;

    const run = deliveryService.sendDue(db).then(() => {
      ended = true;
    });
    await vi.waitFor(() => expect(sentry.flush).toHaveBeenCalledWith(2000));
    await setTimeout(50);
    expect(ended).toBe(false);

    flushed(true);
    await run;
  });

  it.each([
    ["the usual gap", 59.5, {}],
    ["the requested wait", 10, { "retry-after": "3600" }],
    ["an absurd wait", 0, { "retry-after": String(Number.MAX_SAFE_INTEGER) }],
  ])(
    "gives up at once when %s would end after the lifetime",
    async (_, age, headers: Record<string, string>) => {
      const warn = vi.spyOn(logger, "warn");
      const ids = await idsOf(
        await waiting([await addDevice(org.employee.userId, PHONE)], {
          createdAt: minutesAgo(age),
        }),
      );
      refuse(PHONE, refusal(429, headers));

      await expect(deliveryService.sendDue(db)).resolves.toEqual({
        ...NOTHING,
        failed: 1,
      });

      expect(await deliveryTo(PHONE)).toMatchObject({
        attempts: 1,
        sentAt: null,
        failedAt: expect.any(Temporal.Instant),
      });
      expect(warn).toHaveBeenCalledWith(
        { ...ids, reason: "no time for another attempt" },
        "Delivery given up",
      );
      expect(sentry.captureException).toHaveBeenCalledOnce();
    },
  );

  it("gives up once the lifetime is over, without calling the push service", async () => {
    const info = vi.spyOn(logger, "info");
    const ids = await idsOf(
      await waiting([await addDevice(org.employee.userId, PHONE)], {
        createdAt: minutesAgo(60),
      }),
    );

    const summary = await deliveryService.sendDue(db);

    expect(summary).toEqual({ ...NOTHING, failed: 1 });
    expect(sendNotification).not.toHaveBeenCalled();
    expect(await deliveryTo(PHONE)).toMatchObject({
      attempts: 0,
      sentAt: null,
      failedAt: expect.any(Temporal.Instant),
    });
    expect(info).toHaveBeenCalledExactlyOnceWith(
      { ...ids, reason: "lifetime over" },
      "Delivery given up",
    );
    expect(sentry.captureException).not.toHaveBeenCalled();
    expect(sentry.flush).not.toHaveBeenCalled();
  });

  it("lets a text that throws run out of time like any other", async () => {
    vi.mocked(renderNotification).mockImplementation(() => {
      throw new Error("broken text");
    });
    const phone = await addDevice(org.employee.userId, PHONE);
    await waiting([phone], { createdAt: minutesAgo(60) });

    await expect(deliveryService.sendDue(db)).resolves.toEqual({
      ...NOTHING,
      failed: 1,
    });

    expect((await deliveryTo(PHONE)).failedAt).toEqual(
      expect.any(Temporal.Instant),
    );
  });

  it("gives the push service what is left of the lifetime", async () => {
    await waiting([await addDevice(org.employee.userId, PHONE)], {
      createdAt: minutesAgo(50),
    });

    await deliveryService.sendDue(db);

    const [[, , { TTL }]] = calls();
    expect(Number.isInteger(TTL)).toBe(true);
    expect(TTL).toBeGreaterThan(590);
    expect(TTL).toBeLessThanOrEqual(600);
  });

  it("doesn't push to someone removed or without the location by then", async () => {
    const atMain = { locationId: org.locations.main.id };
    const phone = await addDevice(org.employee.userId, PHONE);
    const tablet = await addDevice(org.admin.userId, TABLET);
    const byAdmin = { membershipId: org.admin.membershipId };

    await waiting([phone], atMain);
    await expect(deliveryService.sendDue(db)).resolves.toMatchObject({
      sent: 1,
    });

    await db
      .update(organizationMemberLocations)
      .set({ locationId: org.locations.annex.id })
      .where(
        eq(organizationMemberLocations.membershipId, org.employee.membershipId),
      );
    const info = vi.spyOn(logger, "info");
    const lost = await idsOf(await waiting([phone], atMain));
    await waiting([tablet], { ...atMain, ...byAdmin });
    await expect(deliveryService.sendDue(db)).resolves.toEqual({
      ...NOTHING,
      sent: 1,
      failed: 1,
    });
    expect(info).toHaveBeenCalledExactlyOnceWith(
      { ...lost, reason: "no access" },
      "Delivery given up",
    );
    // Without a location, being a member is enough.
    await waiting([phone]);
    await expect(deliveryService.sendDue(db)).resolves.toMatchObject({
      sent: 1,
    });

    await db
      .update(organizationMemberships)
      .set({ deletedAt: currentInstant() })
      .where(eq(organizationMemberships.id, org.employee.membershipId));
    await waiting([phone]);
    await expect(deliveryService.sendDue(db)).resolves.toEqual({
      ...NOTHING,
      failed: 1,
    });

    expect(calledEndpoints()).toEqual([PHONE, TABLET, PHONE]);
  });

  it("doesn't push what the person has read by then", async () => {
    const info = vi.spyOn(logger, "info");
    const phone = await addDevice(org.employee.userId, PHONE);
    const read = await idsOf(
      await waiting([phone], { readAt: currentInstant() }),
    );
    await waiting([await addDevice(org.employee.userId, LAPTOP)]);

    const summary = await deliveryService.sendDue(db);

    expect(summary).toEqual({ ...NOTHING, sent: 1, failed: 1 });
    expect(calledEndpoints()).toEqual([LAPTOP]);
    expect(await deliveryTo(PHONE)).toMatchObject({
      attempts: 0,
      sentAt: null,
      failedAt: expect.any(Temporal.Instant),
    });
    expect(info).toHaveBeenCalledExactlyOnceWith(
      { ...read, reason: "already read" },
      "Delivery given up",
    );
  });

  const saveSettings = (
    userId: string,
    settings: { enabled?: boolean; pausedUntil?: Temporal.Instant },
  ) => db.insert(notificationSettings).values({ userId, ...settings });

  const inAnHour = () => currentInstant().add({ milliseconds: 60 * MINUTE });

  it("sends nothing to someone who turned notifications off, and still sends to a colleague", async () => {
    const info = vi.spyOn(logger, "info");
    await addDevice(org.employee.userId, PHONE);
    await addDevice(org.admin.userId, TABLET);
    await saveSettings(org.employee.userId, { enabled: false });

    await notify({ to: { locationId: org.locations.main.id } });

    expect(calledEndpoints()).toEqual([TABLET]);
    expect(await deliveryTo(PHONE)).toMatchObject({
      attempts: 0,
      sentAt: null,
      failedAt: expect.any(Temporal.Instant),
    });
    expect(await deliveryTo(TABLET)).toMatchObject({
      sentAt: expect.any(Temporal.Instant),
      failedAt: null,
    });
    expect(info).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ reason: "turned off" }),
      "Delivery given up",
    );
    const inTheBell = await apiRequest("/notifications", {
      actor: asEmployee(org),
    });
    await expect(inTheBell.json()).resolves.toMatchObject({
      unreadCount: 1,
      items: [{ readAt: null }],
    });
  });

  it("respects a pause made after the notification was created", async () => {
    const info = vi.spyOn(logger, "info");
    await waiting([await addDevice(org.employee.userId, PHONE)]);
    await saveSettings(org.employee.userId, { pausedUntil: inAnHour() });

    await expect(deliveryService.sendDue(db)).resolves.toEqual({
      ...NOTHING,
      failed: 1,
    });

    expect(sendNotification).not.toHaveBeenCalled();
    expect(info).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ reason: "paused" }),
      "Delivery given up",
    );
  });

  it("doesn't retry into a pause", async () => {
    await waiting([await addDevice(org.employee.userId, PHONE)]);
    refuse(PHONE, refusal(500));
    await expect(deliveryService.sendDue(db)).resolves.toEqual({
      ...NOTHING,
      retried: 1,
    });

    await saveSettings(org.employee.userId, { pausedUntil: inAnHour() });
    await letTimePass(1);

    await expect(deliveryService.sendDue(db)).resolves.toEqual({
      ...NOTHING,
      failed: 1,
    });
    expect(calledEndpoints()).toEqual([PHONE]);
    expect(await deliveryTo(PHONE)).toMatchObject({
      attempts: 1,
      sentAt: null,
      failedAt: expect.any(Temporal.Instant),
    });
  });

  it("sends again once a pause has ended", async () => {
    await waiting([await addDevice(org.employee.userId, PHONE)]);
    await saveSettings(org.employee.userId, {
      pausedUntil: currentInstant().subtract({ milliseconds: MINUTE }),
    });

    await expect(deliveryService.sendDue(db)).resolves.toEqual({
      ...NOTHING,
      sent: 1,
    });

    expect(calledEndpoints()).toEqual([PHONE]);
  });

  it("judges each notification in its own organization's time zone", async () => {
    // 25 hours apart, so it is never the same weekday in both.
    const ahead = "Pacific/Kiritimati";
    const behind = "Pacific/Pago_Pago";
    const here = await seedOrganization(db, {
      slug: "kiritimati",
      timeZone: ahead,
    });
    const there = await seedOrganization(db, {
      slug: "pago-pago",
      timeZone: behind,
    });
    const { userId, membershipId } = here.employee;
    const [alsoThere] = await db
      .insert(organizationMemberships)
      .values({
        organizationId: there.organizationId,
        userId,
        role: ORG_ROLE.EMPLOYEE,
        status: MEMBERSHIP_STATUS.ACTIVE,
      })
      .returning({ id: organizationMemberships.id });
    const phone = await addDevice(userId, PHONE);
    const fromHere = await waiting([phone], {
      organizationId: here.organizationId,
      membershipId,
    });
    const fromThere = await waiting([phone], {
      organizationId: there.organizationId,
      membershipId: alsoThere.id,
    });
    await saveSettings(userId, {});
    await db.insert(notificationWorkingHours).values({
      userId,
      weekday: "friday",
      startsAt: "00:00",
      endsAt: "00:00",
    });
    const info = vi.spyOn(logger, "info");
    // Friday 02:00 in Kiritimati, Thursday 01:00 in Pago Pago.
    const now = Temporal.Instant.from("2026-12-24T12:00:00Z");

    await deliveryService.sendDue(db, {
      decide: (context) => decidePush({ ...context, now }),
    });

    const pushed = calls().map(
      ([, payload]) => (JSON.parse(payload) as PushPayload).tag,
    );
    expect(pushed).toEqual([fromHere]);
    expect(info).toHaveBeenCalledExactlyOnceWith(
      { ...(await idsOf(fromThere)), reason: "outside working hours" },
      "Delivery given up",
    );
  });

  it("sends to someone without settings", async () => {
    await addDevice(org.employee.userId, PHONE);

    await notify();

    expect(await db.select().from(notificationSettings)).toEqual([]);
    expect(calledEndpoints()).toEqual([PHONE]);
  });

  it("doesn't push to a device that is someone else's by then", async () => {
    await waiting([await addDevice(org.admin.userId, PHONE)]);

    const summary = await deliveryService.sendDue(db);

    expect(summary).toEqual({ ...NOTHING, failed: 1 });
    expect(sendNotification).not.toHaveBeenCalled();
  });

  it("postpones without using an attempt when the decision is later", async () => {
    await waiting([await addDevice(org.employee.userId, PHONE)]);
    const at = currentInstant().add({ milliseconds: 30 * MINUTE });
    const decide = vi.fn<typeof decidePush>(() => ({ when: "later", at }));

    const summary = await deliveryService.sendDue(db, { decide });

    expect(summary).toEqual({ ...NOTHING, postponed: 1 });
    expect(decide).toHaveBeenCalledExactlyOnceWith({
      membershipId: org.employee.membershipId,
      kind: NOTIFICATION_KIND.TEST satisfies NotificationKind,
      hasAccess: true,
      isRead: false,
      settings: DEFAULT_NOTIFICATION_SETTINGS,
      timeZone: org.timeZone,
      now: expect.any(Temporal.Instant),
    });
    expect(sendNotification).not.toHaveBeenCalled();
    expect(await deliveryTo(PHONE)).toMatchObject({
      attempts: 0,
      nextAttemptAt: at,
      sentAt: null,
      failedAt: null,
    });
  });

  it("asks again in a minute when later is already past", async () => {
    await waiting([await addDevice(org.employee.userId, PHONE)]);
    const decide = vi.fn(() => ({
      when: "later" as const,
      at: Temporal.Instant.fromEpochMilliseconds(0),
    }));

    const summary = await deliveryService.sendDue(db, { decide });

    expect(summary).toEqual({ ...NOTHING, postponed: 1 });
    expect(decide).toHaveBeenCalledOnce();
    expectMinutesFromNow((await deliveryTo(PHONE)).nextAttemptAt, 1);
  });

  it("leaves a kind it doesn't know for a newer version, and sends the rest", async () => {
    const warn = vi.spyOn(logger, "warn");
    await waiting([await addDevice(org.employee.userId, PHONE)], {
      kind: "later_kind",
    });
    await waiting([await addDevice(org.employee.userId, TABLET)]);

    const summary = await deliveryService.sendDue(db);

    expect(summary).toEqual({ ...NOTHING, sent: 1, postponed: 1 });
    expect(calledEndpoints()).toEqual([TABLET]);
    const row = await deliveryTo(PHONE);
    expect(row).toMatchObject({ attempts: 0, sentAt: null, failedAt: null });
    expectMinutesFromNow(row.nextAttemptAt, 1);
    expect(warn).not.toHaveBeenCalled();
  });

  it("gives up on a kind that no version has known for a day", async () => {
    const warn = vi.spyOn(logger, "warn");
    const phone = await addDevice(org.employee.userId, PHONE);
    const kind = "later_kind";
    const old = await idsOf(
      await waiting([phone], { kind, createdAt: minutesAgo(24 * 60) }),
    );

    const summary = await deliveryService.sendDue(db);

    expect(summary).toEqual({ ...NOTHING, failed: 1 });
    expect((await deliveryTo(PHONE)).failedAt).toEqual(
      expect.any(Temporal.Instant),
    );
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      { ...old, reason: "unknown kind" },
      "Delivery given up",
    );
  });

  it("fails data that doesn't fit the kind, and sends the rest", async () => {
    const warn = vi.spyOn(logger, "warn");
    const misfit = await idsOf(
      await waiting([await addDevice(org.employee.userId, LAPTOP)], {
        data: "not what the kind holds",
      }),
    );
    await waiting([await addDevice(org.employee.userId, TABLET)]);

    const summary = await deliveryService.sendDue(db);

    expect(summary).toEqual({ ...NOTHING, sent: 1, failed: 1 });
    expect(calledEndpoints()).toEqual([TABLET]);
    expect((await deliveryTo(LAPTOP)).failedAt).toEqual(
      expect.any(Temporal.Instant),
    );
    expect(warn).toHaveBeenCalledExactlyOnceWith(
      { ...misfit, reason: "data doesn't fit the kind" },
      "Delivery given up",
    );
  });

  it("sends the rest when one delivery breaks, and takes that one again later", async () => {
    const error = vi.spyOn(logger, "error");
    const devices = await addEmployeeDevices(25);
    const tablet = await addDevice(org.admin.userId, TABLET);
    // Due first, so it breaks in the first of two batches.
    const broken = await waiting([tablet], {
      membershipId: org.admin.membershipId,
      delivery: {
        nextAttemptAt: currentInstant().subtract({ milliseconds: MINUTE }),
      },
    });
    await waiting(devices);
    const decide = (context: PushContext) => {
      if (context.membershipId === org.admin.membershipId) {
        throw new Error("a bug");
      }
      return decidePush(context);
    };

    const summary = await deliveryService.sendDue(db, { decide });

    expect(summary).toEqual({ ...NOTHING, sent: 25 });
    expect(error).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        err: expect.objectContaining({ message: "a bug" }),
        notificationId: broken,
      }),
      expect.any(String),
    );
    expect(sentry.captureException).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ message: "a bug" }),
      {
        tags: { background_task: "send notifications" },
        extra: await idsOf(broken),
      },
    );
    expect(sentry.flush).toHaveBeenCalledOnce();
    const row = await deliveryTo(TABLET);
    expect(row).toMatchObject({ attempts: 0, sentAt: null, failedAt: null });
    expectMinutesFromNow(row.nextAttemptAt, 1);
  });

  it("leaves deliveries waiting when push isn't configured", async () => {
    await addDevice(org.employee.userId, PHONE);
    const subject = env.VAPID_SUBJECT;
    env.VAPID_SUBJECT = undefined;
    try {
      await notify();
      await expect(deliveryService.sendDue(db)).resolves.toEqual(NOTHING);
    } finally {
      env.VAPID_SUBJECT = subject;
    }
    expect(sendNotification).not.toHaveBeenCalled();

    await expect(deliveryService.sendDue(db)).resolves.toEqual({
      ...NOTHING,
      sent: 1,
    });
  });

  it("leaves nothing for the live job to push from a preview, which shares its database", async () => {
    await addDevice(org.employee.userId, PHONE);
    env.isPreview = true;
    try {
      await notify();
    } finally {
      env.isPreview = false;
    }

    expect(await db.select().from(notifications)).toHaveLength(1);
    expect(await deliveryService.sendDue(db)).toEqual(NOTHING);
    expect(await deliveries()).toEqual([]);
    expect(sendNotification).not.toHaveBeenCalled();
  });

  it("drops what is waiting when the device changes hands", async () => {
    await waiting([await addDevice(org.employee.userId, PHONE)]);

    const response = await apiRequest("/push-subscriptions", {
      method: "POST",
      actor: asAdmin(org),
      body: JSON.stringify({
        endpoint: PHONE,
        keys: { p256dh: "admin-p256dh", auth: "admin-auth" },
        locale: "bg",
      }),
    });

    expect(response.status).toBe(204);
    expect(await db.select().from(notificationDeliveries)).toEqual([]);
    await expect(deliveryService.sendDue(db)).resolves.toEqual(NOTHING);
  });

  const runJob = (secret?: string) =>
    apiRequest("/internal/notifications/send", {
      headers: secret ? { Authorization: `Bearer ${secret}` } : {},
    });

  it("sends what is waiting when the job runs", async () => {
    await waiting([await addDevice(org.employee.userId, PHONE)]);

    const response = await runJob(CRON_SECRET);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ ...NOTHING, sent: 1 });
    expect(calledEndpoints()).toEqual([PHONE]);
  });

  it("refuses the send job without the cron secret", async () => {
    await waiting([await addDevice(org.employee.userId, PHONE)]);

    expect((await runJob()).status).toBe(401);
    expect((await runJob("wrong-secret")).status).toBe(401);
    expect(sendNotification).not.toHaveBeenCalled();
  });
});
