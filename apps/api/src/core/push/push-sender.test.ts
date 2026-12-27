import { createECDH, randomBytes } from "node:crypto";
import pino from "pino";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateVAPIDKeys, WebPushError } from "web-push";
import type { PushResult, PushTarget } from "./push-sender.js";

const sendNotification = vi.hoisted(() => vi.fn());

vi.mock("web-push", async (importOriginal) => ({
  ...(await importOriginal<typeof import("web-push")>()),
  sendNotification,
}));

const ID = "0190f3a2-7b1c-7d4e-9a31-5c2f8e6b1a90";
const SECRET_PATH = "device-secret-token";
const vapid = generateVAPIDKeys();
const target: PushTarget = {
  endpoint: `https://fcm.googleapis.com/fcm/send/${SECRET_PATH}`,
  p256dh: createECDH("prime256v1").generateKeys("base64url"),
  auth: randomBytes(16).toString("base64url"),
};

async function loadSender(env: Record<string, string | undefined> = {}) {
  vi.resetModules();
  const configured = {
    VAPID_PUBLIC_KEY: vapid.publicKey,
    VAPID_PRIVATE_KEY: vapid.privateKey,
    VAPID_SUBJECT: "mailto:team@example.com",
    ...env,
  };
  for (const [name, value] of Object.entries(configured)) {
    vi.stubEnv(name, value);
  }
  return import("./push-sender.js");
}

async function send(to: PushTarget = target): Promise<PushResult> {
  const { sendPush } = await loadSender();
  return sendPush(to, "{}", { notificationId: ID, ttlSeconds: 3600 });
}

function answer(statusCode: number, headers: Record<string, string> = {}) {
  return new WebPushError(
    "Received unexpected response code",
    statusCode,
    headers,
    `no such subscription: ${target.endpoint}`,
    target.endpoint,
  );
}

async function failure(error: unknown, to?: PushTarget) {
  sendNotification.mockRejectedValue(error);
  const result = await send(to);
  if (result.status !== "failed") throw new Error(`was ${result.status}`);
  return result;
}

/** The error as the logger writes it out. */
const logged = (error: unknown) =>
  JSON.stringify(pino.stdSerializers.err(error as Error));

beforeEach(() => {
  sendNotification.mockReset().mockResolvedValue({ statusCode: 201 });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe("sendPush", () => {
  it("asks for high urgency, the given lifetime, a 10 second timeout and the id without dashes as topic", async () => {
    await expect(send()).resolves.toEqual({ status: "sent" });

    expect(sendNotification).toHaveBeenCalledExactlyOnceWith(
      {
        endpoint: target.endpoint,
        keys: { p256dh: target.p256dh, auth: target.auth },
      },
      "{}",
      {
        vapidDetails: {
          subject: "mailto:team@example.com",
          publicKey: vapid.publicKey,
          privateKey: vapid.privateKey,
        },
        TTL: 3600,
        urgency: "high",
        topic: "0190f3a27b1c7d4e9a315c2f8e6b1a90",
        timeout: 10_000,
      },
    );
  });

  it.each([404, 410])("%i means the device is gone", async (status) => {
    sendNotification.mockRejectedValue(answer(status));

    await expect(send()).resolves.toEqual({ status: "gone" });
  });

  it.each([301, 400, 403, 413, 429, 500])(
    "%i is a failure to try again",
    async (status) => {
      const result = await failure(answer(status));

      expect(result.retryAfterSeconds).toBeNull();
      expect(String(result.error)).toContain(
        `fcm.googleapis.com failed: status ${status}`,
      );
    },
  );

  it.each([
    ["120", 120],
    ["0", 0],
    ["Thu, 24 Dec 2026 12:02:00 GMT", 120],
    ["Thu, 24 Dec 2026 11:00:00 GMT", 0],
    ["-5", null],
    ["1.5", null],
    ["soon", null],
    ["later GMT", null],
    ["9".repeat(30), null],
    ["", null],
  ])("reads Retry-After %j as %j seconds", async (header, seconds) => {
    vi.useFakeTimers({ now: Temporal.Instant.from("2026-12-24T12:00:00Z") });

    const result = await failure(answer(429, { "retry-after": header }));

    expect(result.retryAfterSeconds).toBe(seconds);
  });

  it("treats a timeout as a failure", async () => {
    const result = await failure(new Error("Socket timeout"));

    expect(result.retryAfterSeconds).toBeNull();
    expect(String(result.error)).toContain("Socket timeout");
  });

  it("gives up after 10 seconds on a request that never settles", async () => {
    sendNotification.mockReturnValue(new Promise(() => {}));
    const { sendPush } = await loadSender();
    vi.useFakeTimers();

    const result = sendPush(target, "{}", {
      notificationId: ID,
      ttlSeconds: 3600,
    });
    await vi.advanceTimersByTimeAsync(10_000);

    await expect(result).resolves.toMatchObject({ status: "failed" });
  });

  it("names a network error by its code", async () => {
    const error = Object.assign(new Error("getaddrinfo ENOTFOUND x"), {
      code: "ENOTFOUND",
    });

    const result = await failure(error);

    expect(String(result.error)).toContain("failed: ENOTFOUND");
  });

  it("fails rather than throws on an error whose code is no text", async () => {
    const error = Object.assign(new Error("broken"), { code: 42 });

    const result = await failure(error);

    expect(String(result.error)).toContain("failed: broken");
  });

  it("withholds a message quoting the token in a Windows address", async () => {
    const token = "BQYAAAC%2bdevice-token";
    const result = await failure(new Error(`bad query token=${token}`), {
      ...target,
      endpoint: `https://wns2-db5p.notify.windows.com/w/?token=${token}`,
    });

    expect(logged(result.error)).not.toContain(token);
    expect(String(result.error)).toContain("reason withheld");
  });

  it.each([
    ["an HTTP answer", answer(500, { "x-echo": target.endpoint })],
    ["a message quoting the address", new Error(`bad ${target.endpoint}`)],
    [
      "a message quoting the path",
      new Error(`bad path /fcm/send/${SECRET_PATH}`),
    ],
    [
      "a message quoting the keys",
      new Error(`bad keys ${target.p256dh} ${target.auth}`),
    ],
    [
      "a message quoting the private key",
      new Error(`bad key ${vapid.privateKey}`),
    ],
    [
      "a property and a cause",
      Object.assign(new Error("Invalid URL", { cause: answer(500) }), {
        input: target.endpoint,
      }),
    ],
    ["a thrown string", target.endpoint],
  ])("keeps the device's secrets out of the log after %s", async (_, error) => {
    const result = await failure(error);

    const line = logged(result.error);
    for (const secret of [
      SECRET_PATH,
      target.p256dh,
      target.auth,
      vapid.privateKey,
    ]) {
      expect(line).not.toContain(secret);
    }
    expect(line).toContain("fcm.googleapis.com");
  });

  it("fails rather than throws on an address that is no URL", async () => {
    const result = await failure(new Error("cannot read not a url"), {
      ...target,
      endpoint: "not a url",
    });

    expect(logged(result.error)).not.toContain("not a url");
  });

  it.each([
    ["a malformed device key", { p256dh: "abc" }, {}],
    ["a malformed VAPID key", {}, { VAPID_PRIVATE_KEY: "abc" }],
    ["a subject that is no address", {}, { VAPID_SUBJECT: "team" }],
  ])("fails rather than throws on %s", async (_, device, env) => {
    // The library itself, which refuses these before it opens a connection.
    const library =
      await vi.importActual<typeof import("web-push")>("web-push");
    sendNotification.mockImplementation(library.sendNotification);
    const { sendPush } = await loadSender(env);

    const result = await sendPush(
      { ...target, endpoint: "https://push.invalid/x", ...device },
      "{}",
      { notificationId: ID, ttlSeconds: 3600 },
    );

    expect(result).toMatchObject({ status: "failed" });
    expect(sendNotification).toHaveBeenCalledOnce();
  });
});

describe("isPushConfigured", () => {
  it("is configured with the keys and the subject", async () => {
    const { isPushConfigured } = await loadSender();

    expect(isPushConfigured()).toBe(true);
  });

  it.each([
    ["production", true],
    ["preview", false],
  ])("with keys on a %s deployment is %s", async (VERCEL_ENV, expected) => {
    const { isPushConfigured, sendPush } = await loadSender({ VERCEL_ENV });
    sendNotification.mockResolvedValue({ statusCode: 201 });

    expect(isPushConfigured()).toBe(expected);
    await sendPush(target, "{}", { notificationId: ID, ttlSeconds: 3600 });
    expect(sendNotification).toHaveBeenCalledTimes(expected ? 1 : 0);
  });

  it.each(["VAPID_PUBLIC_KEY", "VAPID_PRIVATE_KEY", "VAPID_SUBJECT"])(
    "is not configured without %s, and nothing is sent",
    async (name) => {
      const { isPushConfigured, sendPush } = await loadSender({
        [name]: undefined,
      });

      expect(isPushConfigured()).toBe(false);
      await expect(
        sendPush(target, "{}", { notificationId: ID, ttlSeconds: 3600 }),
      ).resolves.toMatchObject({ status: "failed", retryAfterSeconds: null });
      expect(sendNotification).not.toHaveBeenCalled();
    },
  );
});
