import { LIVE_EVENT } from "@haccp/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Db } from "../db/client.js";

const URL_ = "https://project.supabase.invalid";
const KEY = "sb_secret_unit_key";

const fetchMock = vi.fn<typeof fetch>();
// The wrapper only needs a transaction that runs the work and commits.
const db = {
  transaction: (work: (tx: object) => unknown) => work({}),
} as unknown as Db;

async function loadLive(env: Record<string, string | undefined> = {}) {
  vi.resetModules();
  const configured = {
    SUPABASE_URL: URL_,
    SUPABASE_SECRET_KEY: KEY,
    ...env,
  };
  for (const [name, value] of Object.entries(configured)) {
    vi.stubEnv(name, value);
  }
  const { publishLive } = await import("./live.js");
  const { transactionWithEffects } = await import("../db/after-commit.js");
  const { settleBackground } = await import("../background.js");
  const { logger } = await import("../../lib/logger.js");
  const warn = vi.spyOn(logger, "warn").mockImplementation(() => {});
  const error = vi.spyOn(logger, "error").mockImplementation(() => {});

  return {
    warn,
    error,
    async publish(clerkUserIds: (string | null)[]) {
      await transactionWithEffects(db, (tx) => {
        publishLive(tx, LIVE_EVENT.NOTIFICATIONS, clerkUserIds);
        return Promise.resolve();
      });
      await settleBackground();
    },
  };
}

function sent() {
  const [url, init] = fetchMock.mock.calls[0];
  const body = JSON.parse(init?.body as string) as { messages: unknown[] };
  return { url, init, body };
}

const message = (clerkUserId: string) => ({
  topic: `user:${clerkUserId}`,
  event: "notifications",
  payload: {},
  private: true,
});

beforeEach(() => {
  fetchMock
    .mockReset()
    .mockImplementation(() =>
      Promise.resolve(new Response(null, { status: 202 })),
    );
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("publishLive", () => {
  it("sends one private message per person in one request, with an empty payload", async () => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    const live = await loadLive();

    await live.publish(["user_a", "user_b"]);

    expect(fetchMock).toHaveBeenCalledOnce();
    const { url, init, body } = sent();
    expect(url).toBe(`${URL_}/realtime/v1/api/broadcast`);
    expect(init?.method).toBe("POST");
    // A secret key is not a JWT, so it goes in no Authorization header.
    expect(init?.headers).toStrictEqual({
      apikey: KEY,
      "Content-Type": "application/json",
    });
    expect(body).toStrictEqual({
      messages: [message("user_a"), message("user_b")],
    });
    expect(timeout).toHaveBeenCalledExactlyOnceWith(5000);
    expect(init?.signal).toBe(timeout.mock.results[0].value);
    expect(live.warn).not.toHaveBeenCalled();
  });

  it("takes a project address that ends with a slash", async () => {
    const live = await loadLive({ SUPABASE_URL: `${URL_}/` });

    await live.publish(["user_a"]);

    expect(sent().url).toBe(`${URL_}/realtime/v1/api/broadcast`);
  });

  it("skips people who have no Clerk id yet, and repeated ones", async () => {
    const live = await loadLive();

    await live.publish([null, "user_a", "user_a", null, "user_b"]);

    expect(sent().body.messages).toEqual([
      message("user_a"),
      message("user_b"),
    ]);
  });

  it.each([
    ["nobody", []],
    ["only people without a Clerk id", [null, null]],
  ])("sends nothing to %s", async (_, clerkUserIds) => {
    const live = await loadLive();

    await live.publish(clerkUserIds);

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(["SUPABASE_URL", "SUPABASE_SECRET_KEY"])(
    "sends nothing without the Supabase variables: %s",
    async (name) => {
      const live = await loadLive({ [name]: undefined });

      await live.publish(["user_a"]);

      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it.each([
    [
      "a refused request",
      () => Promise.resolve(new Response("no", { status: 401 })),
      "status 401",
    ],
    [
      "a failed connection",
      () =>
        Promise.reject(
          new TypeError("fetch failed", { cause: { code: "ENOTFOUND" } }),
        ),
      "ENOTFOUND",
    ],
    [
      "no answer in time",
      () => Promise.reject(new DOMException("late", "TimeoutError")),
      "TimeoutError",
    ],
  ])("warns about %s and doesn't throw", async (_, answer, reason) => {
    fetchMock.mockImplementation(answer);
    const live = await loadLive();

    await live.publish(["user_a"]);

    expect(live.warn).toHaveBeenCalledExactlyOnceWith(
      { event: "notifications", reason },
      "Live message not sent",
    );
    // An error here would mean the background wrapper took it for a failed task.
    expect(live.error).not.toHaveBeenCalled();
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  // What fetch says about a key with a line break in it.
  it("keeps the key out of the warning when the error quotes it", async () => {
    fetchMock.mockRejectedValue(
      new TypeError(`Headers.append: "${KEY}" is an invalid header value.`),
    );
    const live = await loadLive();

    await live.publish(["user_a"]);

    expect(live.warn).toHaveBeenCalledExactlyOnceWith(
      { event: "notifications", reason: "TypeError" },
      "Live message not sent",
    );
  });
});
