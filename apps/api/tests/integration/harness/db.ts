import { sql } from "drizzle-orm";
import type { Db } from "../../../src/core/db/client.js";

let cachedTableNames: string[] | null = null;

/**
 * Empties every application table between tests.
 *
 * Transaction-per-test rollback cannot work here: requests use the module-scope
 * `db` singleton and postgres.js hands out a different pooled connection per
 * statement, so the code under test would never be inside the test's transaction.
 *
 * Names come from the catalog so a new table is covered automatically.
 * `schemaname = 'public'` matters — drizzle's migration ledger lives in the
 * `drizzle` schema, and truncating it would make the database look unmigrated.
 */
export async function truncateAll(db: Db): Promise<void> {
  cachedTableNames ??= (
    await db.execute<{ tablename: string }>(
      sql`select tablename from pg_tables where schemaname = 'public'`,
    )
  ).map((row) => row.tablename);

  if (cachedTableNames.length === 0) {
    return;
  }

  const deletes = cachedTableNames
    .map((name) => `delete from "public"."${name}";`)
    .join(" ");

  // `replica` skips foreign keys, so order doesn't matter; it needs a superuser.
  await db.execute(
    sql.raw(
      `do $$ begin set local session_replication_role = replica; ${deletes} end $$`,
    ),
  );
}

/** For tests that must let one transaction run into another. */
export async function someoneWaitsForALock(db: Db): Promise<boolean> {
  const [row] = await db.execute<{ waiting: boolean }>(
    sql`select exists (
      select 1 from pg_stat_activity
      where datname = current_database() and wait_event_type = 'Lock'
    ) as waiting`,
  );
  return row.waiting;
}

/** SQLSTATE from a driver error, for asserting constraints without matching message text. */
export function postgresErrorCode(error: unknown): string | null {
  if (typeof error === "object" && error !== null && "code" in error) {
    const { code } = error;
    if (typeof code === "string") {
      return code;
    }
  }

  if (typeof error === "object" && error !== null && "cause" in error) {
    return postgresErrorCode(error.cause);
  }

  return null;
}

export const PG_ERROR = {
  UNIQUE_VIOLATION: "23505",
  FOREIGN_KEY_VIOLATION: "23503",
  NOT_NULL_VIOLATION: "23502",
  CHECK_VIOLATION: "23514",
} as const;
