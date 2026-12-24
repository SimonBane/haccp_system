import { liveTopic, type LiveEvent } from "@haccp/shared";
import { env } from "../../env.js";
import { logger } from "../../lib/logger.js";
import { afterCommit, type EffectTransaction } from "../db/after-commit.js";

const TIMEOUT_MS = 5000;

// Names and codes only: a message can quote the key, as for an invalid header value.
function reasonFor(error: unknown): string {
  if (!(error instanceof Error)) return "unknown error";
  const { code } = (error.cause ?? {}) as { code?: unknown };
  return typeof code === "string" ? code : error.name;
}

// Never throws and is never retried: the app refetches on its own too.
async function broadcast(
  projectUrl: string,
  secretKey: string,
  event: LiveEvent,
  clerkUserIds: string[],
): Promise<void> {
  const warn = (reason: string) =>
    logger.warn({ event, reason }, "Live message not sent");

  try {
    const response = await fetch(
      `${projectUrl.replace(/\/+$/, "")}/realtime/v1/api/broadcast`,
      {
        method: "POST",
        headers: { apikey: secretKey, "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: clerkUserIds.map((clerkUserId) => ({
            topic: liveTopic(clerkUserId),
            event,
            payload: {},
            private: true,
          })),
        }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      },
    );
    // An unread body keeps the connection busy.
    await response.body?.cancel();
    if (!response.ok) warn(`status ${response.status}`);
  } catch (error) {
    warn(reasonFor(error));
  }
}

/** Tells these people's open apps, once the transaction commits, that something changed. */
export function publishLive(
  tx: EffectTransaction,
  event: LiveEvent,
  clerkUserIds: (string | null)[],
): void {
  const { SUPABASE_URL, SUPABASE_SECRET_KEY } = env;
  const people = [...new Set(clerkUserIds.filter((id) => id !== null))];
  if (!SUPABASE_URL || !SUPABASE_SECRET_KEY || people.length === 0) return;

  afterCommit(tx, "publish live messages", () =>
    broadcast(SUPABASE_URL, SUPABASE_SECRET_KEY, event, people),
  );
}
