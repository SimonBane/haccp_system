import { parseArgs } from "node:util";
import { closeDb, db } from "../core/db/client.js";
import { isPushConfigured } from "../core/push/push-sender.js";
import { closeRedis } from "../core/redis/client.js";
import { env } from "../env.js";
import { sendTestNotification } from "./test-notification/test-notification.js";

const USAGE = `Sends a test notification to one member, to check push on their devices.

  pnpm --filter @haccp/api notify:test --org <clerk org id> --email <address>

  --org     Clerk organization id (org_...).
  --email   Email of an active member of that organization.

Use notify:test:supabase for the hosted database.`;

function parseOptions() {
  const { values } = parseArgs({
    // pnpm forwards a literal "--", which parseArgs would read as the end of options.
    args: process.argv.slice(2).filter((arg) => arg !== "--"),
    options: {
      org: { type: "string" },
      email: { type: "string" },
      help: { type: "boolean", default: false },
    },
  });

  if (values.help || !values.org?.startsWith("org_") || !values.email) {
    return null;
  }

  return { clerkOrgId: values.org, email: values.email };
}

async function main(): Promise<number> {
  const options = parseOptions();
  if (!options) {
    console.log(USAGE);
    return 1;
  }

  console.log(
    `Sending a test notification in ${options.clerkOrgId} on ${new URL(env.DATABASE_URL).host}…`,
  );

  if ((await sendTestNotification(db, options)) === "no_member") {
    console.error(
      `No active member with the email ${options.email} in ${options.clerkOrgId}`,
    );
    return 1;
  }

  console.log(
    isPushConfigured()
      ? "Notification saved. This computer has push keys, so it has already tried their devices. Only registered devices get a push, and none if the person turned notifications off, paused them or is outside working hours."
      : "Notification saved. This computer has no push keys: on the hosted database, the job pushes it within a minute. Only registered devices get a push, and none if the person turned notifications off, paused them or is outside working hours.",
  );
  return 0;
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
