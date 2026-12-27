import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { db } from "../../src/core/db/client.js";
import { locations } from "../../src/core/db/schema/index.js";
import { PG_ERROR, postgresErrorCode, truncateAll } from "./harness/db.js";
import { TEST_REDIS_URL } from "./harness/test-env.js";
import { workerDatabaseUrl, workerRedisUrl } from "./harness/worker.js";

describe("integration test workers", () => {
  it("gives each worker its own database, still named as a test one", () => {
    const base = "postgresql://u:p@localhost:5432/haccp_test";

    expect(workerDatabaseUrl(base, 3)).toBe(
      "postgresql://u:p@localhost:5432/haccp_w3_test",
    );
  });

  it("counts Redis indexes down from the configured one", () => {
    const base = "redis://localhost:6379/15";

    expect(workerRedisUrl(base, 1)).toBe("redis://localhost:6379/15");
    expect(workerRedisUrl(base, 8)).toBe("redis://localhost:6379/8");
  });

  it.each([
    ["redis://localhost:6379/7", 8],
    ["redis://localhost:6379", 1],
  ])("refuses to reach a local app's Redis index: %s", (url, worker) => {
    expect(() => workerRedisUrl(url, worker)).toThrow(/TEST_REDIS_URL/);
  });

  it("runs against this worker's database and Redis index", async () => {
    const worker = Number(process.env.VITEST_POOL_ID);
    const [row] = await db.execute<{ name: string }>(
      sql`select current_database() as name`,
    );

    expect(row.name).toMatch(new RegExp(`_w${worker}_test$`));
    expect(process.env.REDIS_URL).toBe(workerRedisUrl(TEST_REDIS_URL, worker));
  });

  it("still enforces foreign keys after the wipe", async () => {
    await truncateAll(db);

    const error: unknown = await db
      .insert(locations)
      .values({ organizationId: randomUUID(), name: "Orphan" })
      .then(
        () => null,
        (reason: unknown) => reason,
      );

    expect(postgresErrorCode(error)).toBe(PG_ERROR.FOREIGN_KEY_VIOLATION);
  });
});
