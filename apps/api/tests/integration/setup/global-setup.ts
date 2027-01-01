import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { waitForOtherRuns } from "../harness/run-lock.js";
import { TEST_DATABASE_URL, TEST_REDIS_URL } from "../harness/test-env.js";
import {
  INTEGRATION_WORKERS,
  workerDatabaseUrl,
  workerRedisUrl,
} from "../harness/worker.js";

const migrationsFolder = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../drizzle",
);

/**
 * Builds the test database once per run from the committed migrations.
 *
 * The programmatic migrator, not drizzle-kit: drizzle.config.ts loads .env.local
 * and would point the CLI at the developer's own database.
 */
export default async function setup(): Promise<() => Promise<void>> {
  const url = new URL(TEST_DATABASE_URL);
  const databaseName = decodeURIComponent(url.pathname.slice(1));

  if (!databaseName) {
    throw new Error(`Could not read a database name from ${TEST_DATABASE_URL}`);
  }

  // Every run drops this database; refuse anything that is not clearly the test one.
  if (!databaseName.endsWith("_test")) {
    throw new Error(
      `Refusing to drop "${databaseName}": the integration database name must end in "_test".`,
    );
  }

  // Throws before anything is dropped if the last worker would reach index 0.
  workerRedisUrl(TEST_REDIS_URL, INTEGRATION_WORKERS);

  const adminUrl = new URL(url);
  adminUrl.pathname = "/postgres";

  // Holds the lock until teardown, so it must never be recycled.
  const lock = postgres(adminUrl.toString(), { max: 1, max_lifetime: null });

  try {
    await waitForOtherRuns(lock);
    await createDatabases(url, databaseName, adminUrl);
  } catch (error) {
    await lock.end({ timeout: 5 });
    throw error;
  }

  return () => lock.end({ timeout: 5 });
}

async function createDatabases(
  url: URL,
  databaseName: string,
  adminUrl: URL,
): Promise<void> {
  // onnotice: migrations emit expected "identifier will be truncated" notices.
  const admin = postgres(adminUrl.toString(), { max: 1, onnotice: () => {} });

  try {
    // FORCE so a connection left by an interrupted run cannot block the drop.
    await admin.unsafe(
      `drop database if exists "${databaseName}" with (force)`,
    );
    await admin.unsafe(`create database "${databaseName}"`);
  } finally {
    await admin.end({ timeout: 5 });
  }

  const client = postgres(url.toString(), { max: 1, onnotice: () => {} });

  try {
    await migrate(drizzle(client), { migrationsFolder });
  } finally {
    await client.end({ timeout: 5 });
  }

  const copier = postgres(adminUrl.toString(), { max: 1, onnotice: () => {} });

  try {
    for (let worker = 1; worker <= INTEGRATION_WORKERS; worker++) {
      const { pathname } = new URL(
        workerDatabaseUrl(TEST_DATABASE_URL, worker),
      );
      const copy = decodeURIComponent(pathname.slice(1));
      await copier.unsafe(`drop database if exists "${copy}" with (force)`);
      await copier.unsafe(
        `create database "${copy}" template "${databaseName}"`,
      );
    }
  } finally {
    await copier.end({ timeout: 5 });
  }
}
