import { afterAll, afterEach, beforeEach, expect, vi } from "vitest";
import { clerkFake } from "../harness/clerk-fake.js";
import { supabaseFake } from "../harness/supabase-fake.js";

/**
 * Both exports must be replaced together: auth.ts imports `verifyToken` and
 * clerk-client.ts imports `createClerkClient` from the same specifier, so mocking
 * one leaves the other undefined at module init. `@clerk/backend/errors` stays
 * real — the API classifies failures by instanceof.
 */
vi.mock("@clerk/backend", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@clerk/backend")>();

  return {
    ...actual,
    verifyToken: clerkFake.verifyToken,
    createClerkClient: () => clerkFake.client,
  };
});

// Stands in for every fetch here, so no fetch reaches the network.
vi.stubGlobal("fetch", supabaseFake.fetch);

const { logger } = await import("../../../src/lib/logger.js");

// Injected failures are logged by design; set INTEGRATION_LOG_LEVEL=debug to see them.
logger.level = process.env.INTEGRATION_LOG_LEVEL ?? "silent";

const { db, closeDb } = await import("../../../src/core/db/client.js");
const { closeRedis } = await import("../../../src/core/redis/client.js");
const { truncateAll } = await import("../harness/db.js");
const { flushTestRedis } = await import("../harness/redis.js");

beforeEach(async () => {
  // Clerk first so a fixture seeded in the test body registers against a clean
  // fake; caches last, or they would still describe the rows just deleted.
  clerkFake.reset();
  supabaseFake.reset();
  await truncateAll(db);
  await flushTestRedis();
});

// A caller may swallow the fake's error, so the test fails here as well.
afterEach(() => {
  expect(supabaseFake.strays).toEqual([]);
});

afterAll(async () => {
  await closeRedis();
  await closeDb();
});
