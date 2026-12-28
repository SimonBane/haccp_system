import type { Sql } from "postgres";

const RUN_LOCK = 4872;

/**
 * Worktrees share the test databases, so their runs take turns; side by side is slower.
 * Postgres frees the lock when `connection` ends, even if the run is killed.
 */
export async function waitForOtherRuns(connection: Sql): Promise<void> {
  const [{ free }] = await connection<{ free: boolean }[]>`
    select pg_try_advisory_lock(${RUN_LOCK}) as free`;

  if (!free) {
    console.log("Waiting for another integration test run to finish...");
    await connection`select pg_advisory_lock(${RUN_LOCK})`;
  }
}
