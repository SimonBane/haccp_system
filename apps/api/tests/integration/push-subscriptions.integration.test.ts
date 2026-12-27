import type { PushSubscriptionInput } from "@haccp/shared";
import { eq, sql } from "drizzle-orm";
import pino from "pino";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "../../src/core/db/client.js";
import { pushSubscriptions, users } from "../../src/core/db/schema/index.js";
import { logger } from "../../src/lib/logger.js";
import { someoneWaitsForALock } from "./harness/db.js";
import { seedOrganization, type SeededOrg } from "./harness/fixtures.js";
import {
  apiRequest,
  asAdmin,
  asEmployee,
  type Actor,
} from "./harness/request.js";

/** What the logger itself does to an error before writing it. */
const serializers = (
  logger as unknown as Record<symbol, { err: (error: Error) => unknown }>
)[pino.symbols.serializersSym];

const PHONE = "https://fcm.googleapis.com/fcm/send/phone";
const LAPTOP = "https://web.push.apple.com/laptop";

const device = (
  overrides: Partial<PushSubscriptionInput> = {},
): PushSubscriptionInput => ({
  endpoint: PHONE,
  keys: { p256dh: "first-p256dh", auth: "first-auth" },
  locale: "bg",
  ...overrides,
});

const register = (actor: Actor, input: unknown) =>
  apiRequest("/push-subscriptions", {
    method: "POST",
    actor,
    body: JSON.stringify(input),
  });

const remove = (actor: Actor, endpoint: string) =>
  apiRequest("/push-subscriptions", {
    method: "DELETE",
    actor,
    body: JSON.stringify({ endpoint }),
  });

const rows = () =>
  db.select().from(pushSubscriptions).orderBy(pushSubscriptions.endpoint);

describe("push subscriptions API", () => {
  let org: SeededOrg;

  beforeEach(async () => {
    org = await seedOrganization(db, { slug: "devices" });
  });

  it("registers a device once, and refreshes its keys and language", async () => {
    const response = await register(asEmployee(org), device());
    expect(response.status).toBe(204);
    const [first] = await rows();
    expect(first).toMatchObject({
      userId: org.employee.userId,
      endpoint: PHONE,
      p256dh: "first-p256dh",
      auth: "first-auth",
      locale: "bg",
    });
    const stale = Temporal.Instant.from("2020-01-01T00:00:00Z");
    await db.update(pushSubscriptions).set({ updatedAt: stale });

    const again = await register(
      asEmployee(org),
      device({
        keys: { p256dh: "later-p256dh", auth: "later-auth" },
        locale: "en",
      }),
    );

    expect(again.status).toBe(204);
    const after = await rows();
    expect(after).toEqual([
      {
        ...first,
        p256dh: "later-p256dh",
        auth: "later-auth",
        locale: "en",
        updatedAt: expect.any(Temporal.Instant),
      },
    ]);
    expect(after[0].updatedAt.epochMilliseconds).toBeGreaterThan(
      stale.epochMilliseconds,
    );
  });

  it("hands a device over to the person who signed in on it", async () => {
    await register(asEmployee(org), device());
    const [before] = await rows();

    const response = await register(
      asAdmin(org),
      device({
        keys: { p256dh: "admin-p256dh", auth: "admin-auth" },
        locale: "en",
      }),
    );

    expect(response.status).toBe(204);
    const after = await rows();
    expect(after).toMatchObject([
      {
        userId: org.admin.userId,
        endpoint: PHONE,
        p256dh: "admin-p256dh",
        auth: "admin-auth",
        locale: "en",
      },
    ]);
    // A new id, so whatever waited for the previous person goes with the old row.
    expect(after[0].id).not.toBe(before.id);
  });

  it("gives a device two people register at once wholly to the last one", async () => {
    let inserted!: () => void;
    let commit!: () => void;
    const isInserted = new Promise<void>((resolve) => (inserted = resolve));
    const mayCommit = new Promise<void>((resolve) => (commit = resolve));
    // Uncommitted, so the request can't see it to delete it and hits the conflict.
    const first = db.transaction(async (tx) => {
      await tx.insert(pushSubscriptions).values({
        userId: org.admin.userId,
        endpoint: PHONE,
        p256dh: "admin-p256dh",
        auth: "admin-auth",
        locale: "en",
      });
      inserted();
      await mayCommit;
    });
    await isInserted;

    const second = register(asEmployee(org), device());
    try {
      await vi.waitFor(async () =>
        expect(await someoneWaitsForALock(db)).toBe(true),
      );
    } finally {
      commit();
      await first;
    }

    expect((await second).status).toBe(204);
    expect(await rows()).toMatchObject([
      {
        userId: org.employee.userId,
        p256dh: "first-p256dh",
        auth: "first-auth",
        locale: "bg",
      },
    ]);
  });

  it("removes only the caller's own device", async () => {
    await register(asEmployee(org), device());
    await register(asEmployee(org), device({ endpoint: LAPTOP }));

    const others = await remove(asAdmin(org), PHONE);
    expect(others.status).toBe(204);
    expect(await rows()).toHaveLength(2);

    const own = await remove(asEmployee(org), PHONE);
    expect(own.status).toBe(204);
    expect((await rows()).map((row) => row.endpoint)).toEqual([LAPTOP]);

    expect((await remove(asEmployee(org), PHONE)).status).toBe(204);
    expect(await rows()).toHaveLength(1);
  });

  it("answers 400 for an unknown push service", async () => {
    const endpoint = "https://push.example.com/secret-address";

    const responses = [
      await register(asEmployee(org), device({ endpoint })),
      await remove(asEmployee(org), endpoint),
    ];

    for (const response of responses) {
      expect(response.status).toBe(400);
      expect(await response.text()).not.toContain("secret-address");
    }
    expect(await rows()).toEqual([]);
  });

  it("keeps the device's address out of the log when the database refuses", async () => {
    const log = vi.spyOn(logger, "error");
    await db.execute(
      sql`alter table push_subscriptions add constraint refuse_all check (false) not valid`,
    );
    try {
      const response = await register(asEmployee(org), device());

      expect(response.status).toBe(500);
      expect(log).toHaveBeenCalledOnce();
      const [{ err }] = log.mock.calls[0] as unknown as [{ err: Error }];
      const written = JSON.stringify(serializers.err(err));
      expect(written).toContain("refuse_all");
      expect(written).not.toContain(PHONE);
      expect(written).not.toMatch(/first-(p256dh|auth)/);
    } finally {
      await db.execute(
        sql`alter table push_subscriptions drop constraint refuse_all`,
      );
      log.mockRestore();
    }
  });

  it("forgets a person's devices with the person", async () => {
    const [user] = await db
      .insert(users)
      .values({ firstName: "Ivo", lastName: "Gone" })
      .returning();
    await db.insert(pushSubscriptions).values({
      userId: user.id,
      endpoint: PHONE,
      p256dh: "p256dh",
      auth: "auth",
      locale: "bg",
    });

    await db.delete(users).where(eq(users.id, user.id));

    expect(await rows()).toEqual([]);
  });

  it("refuses a request without a signed-in member", async () => {
    const response = await apiRequest("/push-subscriptions", {
      method: "POST",
      body: JSON.stringify(device()),
    });

    expect(response.status).toBe(401);
  });
});
