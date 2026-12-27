import { currentInstant } from "@haccp/shared";
import * as Sentry from "@sentry/hono/node";
import { sendNotification, WebPushError } from "web-push";
import { env } from "../../env.js";

const TIMEOUT_MS = 10_000;

export type PushTarget = { endpoint: string; p256dh: string; auth: string };

export type PushResult =
  | { status: "sent" }
  | { status: "gone" }
  | { status: "failed"; retryAfterSeconds: number | null; error: unknown };

function vapidDetails() {
  const {
    VAPID_SUBJECT: subject,
    VAPID_PUBLIC_KEY: publicKey,
    VAPID_PRIVATE_KEY: privateKey,
  } = env;
  return !env.isPreview && subject && publicKey && privateKey
    ? { subject, publicKey, privateKey }
    : null;
}

export function isPushConfigured(): boolean {
  return vapidDetails() !== null;
}

// The library's timeout only covers a silent socket, and a reply cut off midway never settles.
async function withDeadline<T>(request: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error("No answer in time")),
      TIMEOUT_MS,
    );
  });

  try {
    return await Promise.race([request, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

// Seconds or an HTTP date. Date.parse alone would read "-5" as a date.
function parseRetryAfter(value: string | undefined): number | null {
  if (!value) return null;
  if (/^\d+$/.test(value)) {
    const seconds = Number(value);
    return Number.isSafeInteger(seconds) ? seconds : null;
  }

  // oxlint-disable-next-line no-restricted-globals -- Temporal reads no HTTP dates
  const at = value.endsWith(" GMT") ? Date.parse(value) : Number.NaN;
  return Number.isNaN(at)
    ? null
    : Math.max(0, Math.ceil((at - currentInstant().epochMilliseconds) / 1000));
}

// A new Error every time: the library's carries the endpoint, which is a secret.
function failed(
  error: unknown,
  { endpoint, p256dh, auth }: PushTarget,
): PushResult {
  const url = URL.canParse(endpoint) ? new URL(endpoint) : null;
  let retryAfterSeconds: number | null = null;
  let reason = "unknown error";

  if (error instanceof WebPushError) {
    retryAfterSeconds = parseRetryAfter(error.headers["retry-after"]);
    reason = `status ${error.statusCode}`;
  } else if (error instanceof Error) {
    const { code } = error as { code?: unknown };
    reason = typeof code === "string" ? code : error.message;
    const secrets = [
      endpoint,
      url?.pathname,
      url?.search.slice(1),
      p256dh,
      auth,
      env.VAPID_PRIVATE_KEY,
    ];
    if (secrets.some((secret) => secret && reason.includes(secret))) {
      reason = "reason withheld";
    }
  }

  return {
    status: "failed",
    retryAfterSeconds,
    error: new Error(
      `Push to ${url?.host ?? "an unreadable address"} failed: ${reason}`,
    ),
  };
}

/** One call to the device's push service. Never throws. */
export async function sendPush(
  target: PushTarget,
  payload: string,
  {
    notificationId,
    ttlSeconds,
  }: { notificationId: string; ttlSeconds: number },
): Promise<PushResult> {
  const { endpoint, p256dh, auth } = target;

  try {
    const details = vapidDetails();
    if (!details) throw new Error("Push is not configured");

    // Sentry would record the address with every outgoing call.
    const request = Sentry.suppressTracing(() =>
      sendNotification({ endpoint, keys: { p256dh, auth } }, payload, {
        vapidDetails: details,
        TTL: ttlSeconds,
        urgency: "high",
        // A push service replaces an unsent message with the same topic.
        topic: notificationId.replaceAll("-", ""),
        timeout: TIMEOUT_MS,
      }),
    );
    await withDeadline(request);
    return { status: "sent" };
  } catch (error) {
    if (
      error instanceof WebPushError &&
      (error.statusCode === 404 || error.statusCode === 410)
    ) {
      return { status: "gone" };
    }
    return failed(error, target);
  }
}
