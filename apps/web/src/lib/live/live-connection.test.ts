import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { connectLive, type LiveStatus } from "@/lib/live/live-connection";
import type { GetToken } from "@/lib/live/live-token";

type SubscribeStatus = "SUBSCRIBED" | "CHANNEL_ERROR" | "TIMED_OUT" | "CLOSED";

const { FakeRealtimeClient, clients } = vi.hoisted(() => {
  class FakeChannel {
    report: (status: SubscribeStatus) => void = () => {};
    receive: (message: { event: string }) => void = () => {};

    constructor(
      readonly topic: string,
      readonly params: unknown,
      readonly token: string | null,
    ) {}

    on(
      _type: "broadcast",
      _filter: { event: string },
      callback: (message: { event: string }) => void,
    ) {
      this.receive = callback;
      return this;
    }

    subscribe(callback: (status: SubscribeStatus) => void) {
      this.report = callback;
      return this;
    }
  }

  /** Copies what realtime-js 2.121 does: one channel per topic, and leaving reports CLOSED at once. */
  class FakeRealtimeClient {
    created: FakeChannel[] = [];
    open: FakeChannel[] = [];
    sendBuffer: (() => void)[] = [];
    token: string | null = null;
    connected = true;
    disconnecting = false;
    disconnect = vi.fn(() => Promise.resolve("ok"));

    constructor(
      readonly endPoint: string,
      readonly options: {
        params: { apikey: string };
        worker: boolean;
        accessToken: () => Promise<string | null>;
        reconnectAfterMs: (tries: number) => number;
      },
    ) {
      clients.push(this);
    }

    isConnected() {
      return this.connected;
    }

    isDisconnecting() {
      return this.disconnecting;
    }

    setAuth(token: string) {
      this.token = token;
      return Promise.resolve();
    }

    channel(topic: string, params: unknown) {
      const existing = this.open.find((channel) => channel.topic === topic);
      if (existing) {
        return existing;
      }
      const channel = new FakeChannel(topic, params, this.token);
      this.created.push(channel);
      this.open.push(channel);
      return channel;
    }

    removeChannel(channel: FakeChannel) {
      this.open = this.open.filter((other) => other !== channel);
      channel.report("CLOSED");
      return Promise.resolve("ok");
    }
  }

  const clients: FakeRealtimeClient[] = [];
  return { FakeRealtimeClient, clients };
});

vi.mock("@supabase/realtime-js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@supabase/realtime-js")>()),
  RealtimeClient: FakeRealtimeClient,
}));

const TOKEN = `header.${Buffer.from(JSON.stringify({ exp: 4_000_000_000 })).toString("base64url")}.signature`;

type FakePage = { visibilityState: DocumentVisibilityState };

let page: EventTarget & FakePage;

function showPage(visibilityState: DocumentVisibilityState) {
  page.visibilityState = visibilityState;
  page.dispatchEvent(new Event("visibilitychange"));
}

const settle = () => vi.advanceTimersByTimeAsync(0);

function setUp(getToken: GetToken = () => Promise.resolve(TOKEN)) {
  const statuses: LiveStatus[] = [];
  const events: string[] = [];
  const close = connectLive({
    url: "https://project.supabase.co",
    publishableKey: "sb_publishable_test",
    topic: "user:user_1",
    getToken,
    onEvent: (event) => events.push(event),
    onStatus: (status) => statuses.push(status),
  });
  const client = clients.at(-1)!;

  return {
    client,
    close,
    events,
    statuses,
    report: (status: SubscribeStatus) => client.created.at(-1)!.report(status),
  };
}

beforeEach(() => {
  vi.useFakeTimers();
  page = Object.assign<EventTarget, FakePage>(new EventTarget(), {
    visibilityState: "visible",
  });
  vi.stubGlobal("document", page);
});

afterEach(() => {
  clients.length = 0;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("connectLive", () => {
  it("opens the project's socket with the key, fresh tokens and a worker heartbeat", async () => {
    const { client } = setUp();

    expect(client.endPoint).toBe("wss://project.supabase.co/realtime/v1");
    expect(client.options).toMatchObject({
      params: { apikey: "sb_publishable_test" },
      worker: true,
    });
    await expect(client.options.accessToken()).resolves.toBe(TOKEN);
  });

  it("joins the person's topic as a private channel", async () => {
    const { client } = setUp();
    await settle();

    expect(client.created).toHaveLength(1);
    expect(client.created[0]).toMatchObject({
      topic: "user:user_1",
      params: { config: { private: true } },
    });
  });

  it("has the token before it joins", async () => {
    let signIn: (token: string) => void = () => {};
    const { client } = setUp(
      () => new Promise((resolve) => (signIn = resolve)),
    );
    await settle();
    expect(client.created).toHaveLength(0);

    signIn(TOKEN);
    await settle();

    expect(client.created[0]?.token).toBe(TOKEN);
  });

  it("reports connected on SUBSCRIBED and disconnected on anything else", async () => {
    const { report, statuses } = setUp();
    await settle();

    for (const failure of ["CHANNEL_ERROR", "TIMED_OUT", "CLOSED"] as const) {
      report("SUBSCRIBED");
      report(failure);
      await vi.advanceTimersByTimeAsync(1_000);
    }

    expect(statuses).toEqual([
      "connected",
      "disconnected",
      "connected",
      "disconnected",
      "connected",
      "disconnected",
    ]);
  });

  it.each(["CLOSED", "CHANNEL_ERROR", "TIMED_OUT"] as const)(
    "joins again with a new channel 1 second after %s",
    async (failure) => {
      const { client, report } = setUp();
      await settle();
      report("SUBSCRIBED");

      report(failure);
      expect(client.open).toHaveLength(0);
      await vi.advanceTimersByTimeAsync(999);
      expect(client.created).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1);

      expect(client.created).toHaveLength(2);
      expect(client.open).toEqual([client.created[1]]);
    },
  );

  it("tries again when the first join is refused", async () => {
    const { client, report, statuses } = setUp();
    await settle();

    report("CHANNEL_ERROR");
    await vi.advanceTimersByTimeAsync(1_000);
    report("SUBSCRIBED");

    expect(client.open).toEqual([client.created[1]]);
    expect(statuses).toEqual(["disconnected", "connected"]);
  });

  it("waits 1, 2, 5, 10, then 30 seconds between attempts, and starts over once connected", async () => {
    const { client, report } = setUp();
    await settle();

    for (const delay of [1_000, 2_000, 5_000, 10_000, 30_000, 30_000]) {
      const attempts = client.created.length;
      report("CHANNEL_ERROR");
      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(client.created).toHaveLength(attempts);
      await vi.advanceTimersByTimeAsync(1);
      expect(client.created).toHaveLength(attempts + 1);
      expect(client.open).toHaveLength(1);
    }

    report("SUBSCRIBED");
    report("CLOSED");
    const attempts = client.created.length;
    await vi.advanceTimersByTimeAsync(1_000);

    expect(client.created).toHaveLength(attempts + 1);
  });

  it("ignores a channel it has already replaced", async () => {
    const { client, report, statuses } = setUp();
    await settle();
    report("CHANNEL_ERROR");
    await vi.advanceTimersByTimeAsync(1_000);
    report("SUBSCRIBED");

    client.created[0].report("CLOSED");
    await vi.advanceTimersByTimeAsync(60_000);

    expect(client.created).toHaveLength(2);
    expect(statuses).toEqual(["disconnected", "connected"]);
  });

  it("joins again at once when the page becomes visible while disconnected", async () => {
    const { client, report } = setUp();
    await settle();
    report("CLOSED");

    showPage("hidden");
    await settle();
    expect(client.created).toHaveLength(1);
    showPage("visible");
    await settle();
    expect(client.created).toHaveLength(2);

    await vi.advanceTimersByTimeAsync(60_000);
    expect(client.created).toHaveLength(2);
  });

  it("keeps its channel when the page becomes visible while connected", async () => {
    const { client, report } = setUp();
    await settle();
    report("SUBSCRIBED");

    showPage("hidden");
    showPage("visible");
    await vi.advanceTimersByTimeAsync(60_000);

    expect(client.created).toHaveLength(1);
  });

  it("starts from a closed socket when the old one dropped", async () => {
    const { client, report } = setUp();
    await settle();
    report("SUBSCRIBED");
    expect(client.disconnect).not.toHaveBeenCalled();

    client.connected = false;
    report("CHANNEL_ERROR");
    await vi.advanceTimersByTimeAsync(1_000);

    expect(client.disconnect).toHaveBeenCalledTimes(1);
    expect(client.created).toHaveLength(2);
  });

  it("is the only one that reconnects", () => {
    const { client } = setUp();
    const oneDay = 24 * 60 * 60 * 1_000;

    expect(client.options.reconnectAfterMs(1)).toBeGreaterThan(oneDay);
  });

  it("waits for a socket that is still closing", async () => {
    const { client, report } = setUp();
    await settle();
    client.connected = false;
    client.disconnecting = true;

    report("CHANNEL_ERROR");
    await vi.advanceTimersByTimeAsync(1_000);
    expect(client.created).toHaveLength(1);
    expect(client.disconnect).not.toHaveBeenCalled();
    client.disconnecting = false;
    await vi.advanceTimersByTimeAsync(2_000);

    expect(client.created).toHaveLength(2);
  });

  it("does not let joins queue up while offline", async () => {
    const { client, report } = setUp();
    await settle();
    client.connected = false;
    client.sendBuffer.push(() => {});

    report("TIMED_OUT");

    expect(client.sendBuffer).toHaveLength(0);
  });

  it("slows down instead of joining while signed out", async () => {
    const getToken = vi.fn<GetToken>().mockResolvedValue(null);
    const { client, statuses } = setUp(getToken);

    await vi.advanceTimersByTimeAsync(18_000);
    expect(getToken).toHaveBeenCalledTimes(5);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(getToken).toHaveBeenCalledTimes(5);

    expect(client.created).toHaveLength(0);
    expect(statuses).toEqual(["disconnected"]);
  });

  it("recovers after the token could not be read", async () => {
    const getToken = vi
      .fn<GetToken>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(TOKEN);
    const { client, statuses } = setUp(getToken);
    await settle();
    expect(client.created).toHaveLength(0);
    expect(statuses).toEqual(["disconnected"]);

    await vi.advanceTimersByTimeAsync(1_000);

    expect(client.created).toHaveLength(1);
  });

  it("passes known events on and ignores unknown ones", async () => {
    const { client, events } = setUp();
    await settle();

    client.created[0].receive({ event: "notifications" });
    client.created[0].receive({ event: "something-newer" });

    expect(events).toEqual(["notifications"]);
  });

  it("does not join again after being closed by us", async () => {
    const { client, close, report, statuses } = setUp();
    await settle();
    report("SUBSCRIBED");

    close();
    showPage("visible");
    await vi.advanceTimersByTimeAsync(60_000);

    expect(client.open).toHaveLength(0);
    expect(client.created).toHaveLength(1);
    expect(client.disconnect).toHaveBeenCalledTimes(1);
    expect(statuses).toEqual(["connected"]);
  });

  it("stops waiting for the next attempt when closed", async () => {
    const { client, close, report } = setUp();
    await settle();
    report("CLOSED");

    close();
    expect(vi.getTimerCount()).toBe(0);
    showPage("visible");
    await settle();

    expect(client.created).toHaveLength(1);
  });

  it("does not join when closed while the token was on its way", async () => {
    let signIn: (token: string) => void = () => {};
    const { client, close } = setUp(
      () => new Promise((resolve) => (signIn = resolve)),
    );
    await settle();

    close();
    signIn(TOKEN);
    await settle();

    expect(client.created).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("leaves a socket that is already closing to the library's own cleanup", async () => {
    const { client, close } = setUp();
    await settle();
    client.disconnecting = true;

    close();

    expect(client.disconnect).not.toHaveBeenCalled();
  });
});
