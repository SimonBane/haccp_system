import { parseArgs } from "node:util";
import { closeDb, db } from "../core/db/client.js";
import { closeRedis, getRedis } from "../core/redis/client.js";
import { env } from "../env.js";
import { restoreFromClerk, type RestoreOptions } from "./restore/restore.js";
import { SEED_VARIANT } from "./seed/catalog.js";
import { parseSeedDays, parseSeedVariant } from "./seed/options.js";

const USAGE = `Restores every Clerk organization, its users and their memberships into the database,
optionally seeding each one with Bulgarian demo data. Run it after the database is recreated.

  pnpm --filter @haccp/api db:restore [--seed] [--days 60] [--variant standard|no-windows] [--reset]

  --seed     Seed every restored organization (organizations already seeded are skipped).
  --days     With --seed: how many past days of records to generate (1-365, default 60).
  --variant  With --seed: standard (default) or no-windows.
  --reset    With --seed: replace an earlier seed run instead of skipping the organization.

Clerk is read with CLERK_SECRET_KEY, so the env file must hold the key of the Clerk instance
whose organizations belong in this database.`;

function parseOptions(): RestoreOptions | null {
  const { values } = parseArgs({
    // pnpm forwards a literal "--", which parseArgs would read as the end of options.
    args: process.argv.slice(2).filter((arg) => arg !== "--"),
    options: {
      seed: { type: "boolean", default: false },
      days: { type: "string", default: "60" },
      variant: { type: "string", default: SEED_VARIANT.STANDARD },
      reset: { type: "boolean", default: false },
      help: { type: "boolean", default: false },
    },
  });

  const days = parseSeedDays(values.days);
  const variant = parseSeedVariant(values.variant);
  if (values.help || days === null || variant === null) return null;
  if (values.reset && !values.seed) return null;

  return { seed: values.seed ? { days, variant, reset: values.reset } : null };
}

async function main(): Promise<number> {
  const options = parseOptions();
  if (!options) {
    console.log(USAGE);
    return 1;
  }

  try {
    await getRedis();
  } catch {
    console.warn(
      "Redis unavailable: caches from before the reset may still point at deleted rows; flush them",
    );
  }

  console.log(
    `Restoring Clerk organizations into ${new URL(env.DATABASE_URL).host}${options.seed ? ` and seeding each (${options.seed.variant}, ${options.seed.days} days${options.seed.reset ? ", reset" : ""})` : ""}…`,
  );

  const restored = await restoreFromClerk(db, options);

  console.table(
    restored.map(
      ({ clerkOrgId, name, members, skippedMembers, seed, error }) => ({
        clerkOrgId,
        name,
        members,
        skipped: skippedMembers.length,
        seed,
        error: error ?? "",
      }),
    ),
  );
  for (const { clerkOrgId, skippedMembers } of restored) {
    for (const { clerkUserId, reason } of skippedMembers) {
      console.warn(`${clerkOrgId}: skipped ${clerkUserId}: ${reason}`);
    }
  }

  return restored.some((organization) => organization.error) ? 1 : 0;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => Promise.all([closeDb(), closeRedis()]));
