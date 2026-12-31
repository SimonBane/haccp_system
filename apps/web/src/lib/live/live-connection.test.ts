import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import type { connectLive, LiveStatus } from "@/lib/live/live-connection";
import type { GetToken } from "@/lib/live/live-token";

// The real realtime-js runs here, against a fake browser and server, so an upgrade that behaves differently fails.

type JoinPayload = {
  access_token?: string;
  config: { private: boolean };
};
type Frame = [
  joinRef: string | null,
  ref: string | null,
  topic: string,
  event: string,
  payload: unknown,
];
type CloseEvent = { code: number };

const TOPIC = "realtime:user:user_1";
const TOKEN = tokenFor("first");
const MINUTE = 60_000;

function tokenFor(name: string): string {
  const claims = JSON.stringify({ name, exp: 4_000_000_000 });
  return `header.${Buffer.from(claims).toString("base64url")}.signature`;
}

let server: {
  online: boolean;
  joins: "accepted" | "refused" | "unanswered";
  answersHeartbeats: boolean;
  finishesClosing: boolean;
};
let sockets: FakeSocket[];
let joins: JoinPayload[];
let workers: Set<FakeWorker>;
let page: EventTarget & { visibilityState: DocumentVisibilityState };
let connect: typeof connectLive;
let closeAfterTest: () => void;

class FakeSocket {
  static readonly CLOSED = 3;

  readyState: number = 0;
  bufferedAmount = 0;
  sent: Frame[] = [];
  joinRef: string | null = null;
  onopen?: () => void;
  onmessage?: (message: { data: string }) => void;
  onerror?: (error: Event) => void;
  onclose?: (event: CloseEvent) => void;

  constructor(readonly url: string) {
    sockets.push(this);
    queueMicrotask(() => {
      if (this.readyState !== 0) {
        return;
      }
      if (server.online) {
        this.readyState = 1;
        this.onopen?.();
      } else {
        this.readyState = 3;
        this.onerror?.(new Event("error"));
        this.onclose?.({ code: 1006 });
      }
    });
  }

  send(data: string) {
    const frame = JSON.parse(data) as Frame;
    this.sent.push(frame);
    const [joinRef, ref, topic, event, payload] = frame;
    const reply = (status: "ok" | "error", response: object = {}) =>
      queueMicrotask(() =>
        this.receive([joinRef, ref, topic, "phx_reply", { status, response }]),
      );

    if (event === "heartbeat" && server.answersHeartbeats) {
      reply("ok");
    } else if (event === "phx_leave") {
      this.joinRef = null;
      reply("ok");
    } else if (event === "phx_join") {
      joins.push(payload as JoinPayload);
      if (server.joins === "accepted") {
        this.joinRef = joinRef;
        reply("ok");
      } else if (server.joins === "refused") {
        reply("error", { reason: "MissingPartition" });
      }
    }
  }

  receive(frame: Frame) {
    if (this.readyState === 1) {
      this.onmessage?.({ data: JSON.stringify(frame) });
    }
  }

  close() {
    if (this.readyState < 2) {
      this.readyState = 2;
      if (server.finishesClosing) {
        queueMicrotask(() => this.end());
      }
    }
  }

  /** What a socket does when the other side goes away: no error, just a close. */
  end(code = 1000) {
    if (this.readyState !== 3) {
      this.readyState = 3;
      this.joinRef = null;
      this.onclose?.({ code });
    }
  }
}

class FakeWorker {
  onmessage?: (message: { data: { event: string } }) => void;

  constructor() {
    workers.add(this);
  }

  postMessage() {}

  terminate() {
    workers.delete(this);
  }
}

const settle = () => vi.advanceTimersByTimeAsync(0);
const openSockets = () => sockets.filter((socket) => socket.readyState < 2);
const joinedSockets = () => openSockets().filter((socket) => socket.joinRef);

function setVisibility(visibilityState: DocumentVisibilityState) {
  page.visibilityState = visibilityState;
  page.dispatchEvent(new Event("visibilitychange"));
  window.dispatchEvent(new Event("visibilitychange"));
}

function dispatchPersisted(type: "pagehide" | "pageshow") {
  window.dispatchEvent(Object.assign(new Event(type), { persisted: true }));
}

function goBackAndForward() {
  dispatchPersisted("pagehide");
  dispatchPersisted("pageshow");
}

async function beat() {
  workers.forEach((worker) =>
    worker.onmessage?.({ data: { event: "keepAlive" } }),
  );
  await settle();
}

function closeChannel() {
  const [socket] = joinedSockets();
  const ref = socket.joinRef;
  socket.joinRef = null;
  socket.receive([ref, ref, TOPIC, "phx_close", {}]);
}

function dropSocket() {
  joinedSockets()[0].end(1006);
}

function setUp(getToken: GetToken = () => Promise.resolve(TOKEN)) {
  const statuses: LiveStatus[] = [];
  const events: [event: string, payload: unknown][] = [];
  const close = connect({
    url: "https://project.supabase.co",
    publishableKey: "sb_publishable_test",
    topic: "user:user_1",
    getToken,
    onEvent: (event, payload) => events.push([event, payload]),
    onStatus: (status) => statuses.push(status),
  });
  closeAfterTest = close;
  return { close, events, statuses };
}

beforeAll(async () => {
  page = Object.assign<EventTarget, Pick<typeof page, "visibilityState">>(
    new EventTarget(),
    { visibilityState: "visible" },
  );
  vi.stubGlobal("document", page);
  vi.stubGlobal(
    "window",
    Object.assign(new EventTarget(), { Worker: FakeWorker }),
  );
  vi.stubGlobal("Worker", FakeWorker);
  vi.stubGlobal("WebSocket", FakeSocket);

  // The library keeps the `window` it finds when it is first imported.
  ({ connectLive: connect } = await import("@/lib/live/live-connection"));
});

beforeEach(() => {
  server = {
    online: true,
    joins: "accepted",
    answersHeartbeats: true,
    finishesClosing: true,
  };
  sockets = [];
  joins = [];
  workers = new Set();
  vi.useFakeTimers();
  setVisibility("visible");
});

afterEach(async () => {
  closeAfterTest();
  await vi.advanceTimersByTimeAsync(5 * MINUTE);
  vi.useRealTimers();
});

afterAll(() => {
  vi.unstubAllGlobals();
});

describe("connectLive", () => {
  it("opens the project's socket with the publishable key", async () => {
    setUp();
    await settle();

    expect(sockets.map((socket) => socket.url)).toEqual([
      "wss://project.supabase.co/realtime/v1/websocket?apikey=sb_publishable_test&vsn=2.0.0",
    ]);
  });

  it("joins the person's topic as a private channel, with the token", async () => {
    setUp();
    await settle();

    expect(sockets[0].sent[0]).toMatchObject([
      expect.any(String),
      expect.any(String),
      TOPIC,
      "phx_join",
      { access_token: TOKEN, config: { private: true } },
    ]);
  });

  it("reports connected on SUBSCRIBED and disconnected on anything else", async () => {
    const { statuses } = setUp();
    await settle();
    expect(statuses).toEqual(["connected"]);

    closeChannel();
    expect(statuses).toEqual(["connected", "disconnected"]);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(statuses).toEqual(["connected", "disconnected", "connected"]);

    dropSocket();
    expect(statuses.at(-1)).toBe("disconnected");
  });

  it.each([
    ["the server closes the channel", closeChannel],
    ["the socket drops", dropSocket],
  ])("joins again 1 second after %s", async (_case, lose) => {
    const { statuses } = setUp();
    await settle();

    lose();
    await vi.advanceTimersByTimeAsync(999);
    expect(joins).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);

    expect(joins).toHaveLength(2);
    expect(joinedSockets()).toHaveLength(1);
    expect(openSockets()).toHaveLength(1);
    expect(statuses.at(-1)).toBe("connected");
  });

  it("tries again when a join is refused", async () => {
    server.joins = "refused";
    const { statuses } = setUp();
    await settle();
    expect(statuses).toEqual(["disconnected"]);

    server.joins = "accepted";
    await vi.advanceTimersByTimeAsync(1_000);

    expect(joins).toHaveLength(2);
    expect(joinedSockets()).toHaveLength(1);
    expect(statuses).toEqual(["disconnected", "connected"]);
  });

  it("tries again when a join is not answered", async () => {
    server.joins = "unanswered";
    const { statuses } = setUp();
    await settle();
    server.joins = "accepted";

    await vi.advanceTimersByTimeAsync(11_000);

    expect(joinedSockets()).toHaveLength(1);
    expect(statuses).toEqual(["disconnected", "connected"]);
  });

  it("waits 1, 2, 5, 10, then 30 seconds between attempts, and starts over once connected", async () => {
    server.joins = "refused";
    setUp();
    await settle();

    for (const delay of [1_000, 2_000, 5_000, 10_000, 30_000, 30_000]) {
      const attempts = joins.length;
      await vi.advanceTimersByTimeAsync(delay - 1);
      expect(joins).toHaveLength(attempts);
      await vi.advanceTimersByTimeAsync(1);
      expect(joins).toHaveLength(attempts + 1);
    }

    server.joins = "accepted";
    await vi.advanceTimersByTimeAsync(30_000);
    expect(joinedSockets()).toHaveLength(1);
    closeChannel();
    const attempts = joins.length;
    await vi.advanceTimersByTimeAsync(1_000);

    expect(joins).toHaveLength(attempts + 1);
  });

  it("joins once when the server is back after an outage", async () => {
    setUp();
    await settle();
    server.online = false;
    dropSocket();
    await vi.advanceTimersByTimeAsync(5 * MINUTE);
    expect(joins).toHaveLength(1);

    server.online = true;
    await vi.advanceTimersByTimeAsync(30_000);

    expect(joins).toHaveLength(2);
    expect(joinedSockets()).toHaveLength(1);
  });

  it("joins again at once when the page becomes visible while disconnected", async () => {
    setUp();
    await settle();
    closeChannel();

    setVisibility("hidden");
    await settle();
    expect(joins).toHaveLength(1);
    setVisibility("visible");
    await settle();
    expect(joins).toHaveLength(2);

    await vi.advanceTimersByTimeAsync(MINUTE);
    expect(joins).toHaveLength(2);
  });

  it("keeps its connection when the page becomes visible while connected", async () => {
    setUp();
    await settle();

    setVisibility("hidden");
    setVisibility("visible");
    await vi.advanceTimersByTimeAsync(MINUTE);

    expect(joins).toHaveLength(1);
    expect(sockets).toHaveLength(1);
  });

  it("recovers from a dropped socket in a hidden tab", async () => {
    setUp();
    await settle();
    setVisibility("hidden");

    dropSocket();
    await vi.advanceTimersByTimeAsync(1_000);

    expect(joinedSockets()).toHaveLength(1);
  });

  it("recovers when heartbeats go unanswered", async () => {
    const { statuses } = setUp();
    await settle();
    server.answersHeartbeats = false;
    server.finishesClosing = false;
    await beat();
    await vi.advanceTimersByTimeAsync(25_000);
    expect(statuses).toEqual(["connected", "disconnected"]);

    server.answersHeartbeats = true;
    await vi.advanceTimersByTimeAsync(1_000);
    expect(statuses.at(-1)).toBe("connected");
    await beat();
    await vi.advanceTimersByTimeAsync(5 * MINUTE);

    expect(openSockets()).toHaveLength(1);
    expect(statuses).toEqual(["connected", "disconnected", "connected"]);
  });

  it("keeps the new socket when the old one dropped during a heartbeat", async () => {
    const { statuses } = setUp();
    await settle();
    server.answersHeartbeats = false;
    await beat();
    dropSocket();
    server.answersHeartbeats = true;
    await vi.advanceTimersByTimeAsync(1_000);

    await beat();
    await vi.advanceTimersByTimeAsync(MINUTE);

    expect(statuses).toEqual(["connected", "disconnected", "connected"]);
  });

  it("notices a lost connection after the page came back from the back/forward cache", async () => {
    const { statuses } = setUp();
    await settle();

    server.finishesClosing = false;
    goBackAndForward();
    server.finishesClosing = true;
    sockets[0].end();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(joinedSockets()).toHaveLength(1);
    expect(openSockets()).toHaveLength(1);
    expect(statuses).toEqual(["connected", "disconnected", "connected"]);

    joinedSockets()[0].end();
    expect(statuses.at(-1)).toBe("disconnected");
    await vi.advanceTimersByTimeAsync(5_000);

    expect(joinedSockets()).toHaveLength(1);
    expect(statuses.at(-1)).toBe("connected");
  });

  it("starts over after the back/forward cache even if the old socket never reports its end", async () => {
    const { statuses } = setUp();
    await settle();

    server.finishesClosing = false;
    goBackAndForward();
    await vi.advanceTimersByTimeAsync(5_000);

    expect(statuses).toEqual(["connected", "disconnected", "connected"]);
    expect(joinedSockets()).toHaveLength(1);
  });

  it("never lets a connection it gave up open another socket", async () => {
    setUp();
    await settle();
    server.finishesClosing = false;
    closeChannel();
    goBackAndForward();
    setVisibility("hidden");
    setVisibility("visible");
    await vi.advanceTimersByTimeAsync(5_000);
    expect(openSockets()).toHaveLength(1);

    server.finishesClosing = true;
    for (let visit = 0; visit < 3; visit += 1) {
      goBackAndForward();
      setVisibility("hidden");
      setVisibility("visible");
      await vi.advanceTimersByTimeAsync(MINUTE);
      expect(openSockets()).toHaveLength(1);
      expect(joinedSockets()).toHaveLength(1);
      expect(workers.size).toBe(1);
    }
  });

  it("leaves no window listeners behind, however often it joins", async () => {
    const added = vi.spyOn(window, "addEventListener");
    const removed = vi.spyOn(window, "removeEventListener");
    const listening = () => added.mock.calls.length - removed.mock.calls.length;
    const { close } = setUp();
    await settle();
    const whileConnected = listening();

    for (let drop = 0; drop < 3; drop += 1) {
      closeChannel();
      await vi.advanceTimersByTimeAsync(5_000);
    }
    expect(joins).toHaveLength(4);
    expect(listening()).toBe(whileConnected);

    close();
    expect(listening()).toBe(0);
    added.mockRestore();
    removed.mockRestore();
  });

  it("sends a new token with the heartbeat", async () => {
    const getToken = vi.fn<GetToken>().mockResolvedValue(TOKEN);
    setUp(getToken);
    await settle();
    const renewed = tokenFor("renewed");
    getToken.mockResolvedValue(renewed);

    await beat();

    expect(sockets[0].sent.at(-1)).toMatchObject([
      expect.any(String),
      expect.any(String),
      TOPIC,
      "access_token",
      { access_token: renewed },
    ]);
  });

  it("slows down instead of joining while signed out", async () => {
    const getToken = vi.fn<GetToken>().mockResolvedValue(null);
    const { statuses } = setUp(getToken);

    await vi.advanceTimersByTimeAsync(18_000);
    expect(getToken).toHaveBeenCalledTimes(5);
    await vi.advanceTimersByTimeAsync(29_999);
    expect(getToken).toHaveBeenCalledTimes(5);

    expect(sockets).toHaveLength(0);
    expect(statuses).toEqual(["disconnected"]);
  });

  it("recovers after the token could not be read", async () => {
    const getToken = vi
      .fn<GetToken>()
      .mockRejectedValueOnce(new Error("offline"))
      .mockResolvedValue(TOKEN);
    const { statuses } = setUp(getToken);
    await settle();
    expect(statuses).toEqual(["disconnected"]);

    await vi.advanceTimersByTimeAsync(1_000);

    expect(statuses).toEqual(["disconnected", "connected"]);
  });

  it("stops waiting for a token after 10 seconds, and ignores it if it comes later", async () => {
    let answerLate: (token: string) => void = () => {};
    const getToken = vi
      .fn<GetToken>()
      .mockReturnValueOnce(new Promise((resolve) => (answerLate = resolve)))
      .mockResolvedValue(TOKEN);
    const { statuses } = setUp(getToken);

    await vi.advanceTimersByTimeAsync(10_000);
    expect(statuses).toEqual(["disconnected"]);
    answerLate(tokenFor("late"));
    await settle();
    expect(joins).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1_000);

    expect(joins.map((join) => join.access_token)).toEqual([TOKEN]);
    expect(statuses).toEqual(["disconnected", "connected"]);
  });

  it("passes known events on with their payload, and ignores unknown ones", async () => {
    const { events } = setUp();
    await settle();
    const payload = { locationId: "site", date: "2026-01-15" };

    for (const event of ["today", "something-newer"]) {
      const message = { type: "broadcast", event, payload };
      sockets[0].receive([null, null, TOPIC, "broadcast", message]);
    }

    expect(events).toEqual([["today", payload]]);
  });

  it.each([true, false])(
    "leaves nothing behind when closed by us (socket finishes closing: %s)",
    async (finishesClosing) => {
      const { close, statuses } = setUp();
      await settle();
      server.finishesClosing = finishesClosing;

      close();
      await settle();
      expect(workers.size).toBe(0);
      goBackAndForward();
      setVisibility("hidden");
      setVisibility("visible");
      await vi.advanceTimersByTimeAsync(5 * MINUTE);
      goBackAndForward();
      setVisibility("visible");
      await vi.advanceTimersByTimeAsync(5 * MINUTE);

      expect(joins).toHaveLength(1);
      expect(sockets).toHaveLength(1);
      expect(openSockets()).toHaveLength(0);
      expect(vi.getTimerCount()).toBe(0);
      expect(statuses).toEqual(["connected"]);
    },
  );

  it("stops waiting for the next attempt when closed", async () => {
    const { close } = setUp();
    await settle();
    closeChannel();

    close();
    setVisibility("visible");
    await vi.advanceTimersByTimeAsync(5 * MINUTE);

    expect(joins).toHaveLength(1);
    expect(openSockets()).toHaveLength(0);
  });

  it("does not join when closed while the token was on its way", async () => {
    let signIn: (token: string) => void = () => {};
    const { close } = setUp(() => new Promise((resolve) => (signIn = resolve)));
    await settle();

    close();
    expect(vi.getTimerCount()).toBe(0);
    signIn(TOKEN);
    await settle();

    expect(sockets).toHaveLength(0);
  });
});
