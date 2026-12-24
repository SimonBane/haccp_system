import { LIVE_EVENT, type LiveEvent } from "@haccp/shared";
import {
  REALTIME_SUBSCRIBE_STATES,
  RealtimeClient,
  type WebSocketLikeConstructor,
} from "@supabase/realtime-js";
import { getLiveToken, type GetToken } from "@/lib/live/live-token";

const RETRY_DELAYS_MS = [1_000, 2_000, 5_000, 10_000];
const LONGEST_RETRY_DELAY_MS = 30_000;
const TOKEN_TIME_LIMIT_MS = 10_000;

export type LiveStatus = "connected" | "disconnected";

type ConnectLiveOptions = {
  url: string;
  publishableKey: string;
  topic: string;
  getToken: GetToken;
  onEvent: (event: LiveEvent) => void;
  onStatus: (status: LiveStatus) => void;
};

type JoinOptions = Omit<ConnectLiveOptions, "onStatus"> & {
  token: string;
  onJoined: () => void;
  onLost: () => void;
};

function isLiveEvent(event: string): event is LiveEvent {
  return (Object.values(LIVE_EVENT) as string[]).includes(event);
}

function socketUrl(url: string): string {
  return new URL("/realtime/v1", url).href.replace(/^http/, "ws");
}

/** Joins once with its own client: realtime-js carries leftovers of a lost socket into the next one. */
function joinOnce({
  url,
  publishableKey,
  topic,
  getToken,
  token,
  onEvent,
  onJoined,
  onLost,
}: JoinOptions): () => void {
  let dropped = false;

  // The library never removes its window listeners, and they would reopen a dropped client's socket.
  function openSocket(address: string | URL) {
    return dropped
      ? { readyState: WebSocket.CLOSED, close() {} }
      : new WebSocket(address);
  }

  const client = new RealtimeClient(socketUrl(url), {
    params: { apikey: publishableKey },
    accessToken: () => getLiveToken(getToken),
    // Browsers slow a hidden tab's timers below the heartbeat.
    worker: true,
    // `new` on a plain function gives back the object it returns.
    transport: openSocket as unknown as WebSocketLikeConstructor,
    // Leaving the only channel closes the socket too.
    disconnectOnEmptyChannelsAfterMs: 0,
  });
  // A token passed in is set before this returns, so the join carries it.
  void client.setAuth(token);

  const channel = client
    .channel(topic, { config: { private: true } })
    .on("broadcast", { event: "*" }, ({ event }) => {
      if (isLiveEvent(event)) {
        onEvent(event);
      }
    })
    .subscribe((result) => {
      if (dropped) {
        return;
      }
      if (result === REALTIME_SUBSCRIBE_STATES.SUBSCRIBED) {
        onJoined();
      } else {
        onLost();
      }
    });

  return () => {
    dropped = true;
    void client.removeChannel(channel);
    // The library keeps its worker until the socket has closed, which a dead network can prevent.
    client.workerRef?.terminate();
  };
}

export function connectLive({
  onStatus,
  ...options
}: ConnectLiveOptions): () => void {
  let status: LiveStatus | null = null;
  let failedAttempts = 0;
  let attempt = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let drop: (() => void) | null = null;

  function report(next: LiveStatus) {
    if (next !== status) {
      status = next;
      onStatus(next);
    }
  }

  function clearTimer() {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  }

  function endAttempt() {
    attempt += 1;
    clearTimer();
    drop?.();
    drop = null;
  }

  function retryLater() {
    endAttempt();
    const delay = RETRY_DELAYS_MS[failedAttempts] ?? LONGEST_RETRY_DELAY_MS;
    failedAttempts += 1;
    timer = setTimeout(() => void join(), delay);
    report("disconnected");
  }

  async function join() {
    endAttempt();
    const current = attempt;
    timer = setTimeout(retryLater, TOKEN_TIME_LIMIT_MS);
    const token = await getLiveToken(options.getToken).catch(() => null);
    if (current !== attempt) {
      return;
    }
    if (!token) {
      retryLater();
      return;
    }
    clearTimer();
    drop = joinOnce({
      ...options,
      token,
      onJoined: () => {
        failedAttempts = 0;
        report("connected");
      },
      onLost: retryLater,
    });
  }

  function joinWhenVisible() {
    if (document.visibilityState === "visible" && timer) {
      void join();
    }
  }

  function joinWhenRestored(event: PageTransitionEvent) {
    if (event.persisted) {
      void join();
      report("disconnected");
    }
  }

  document.addEventListener("visibilitychange", joinWhenVisible);
  window.addEventListener("pageshow", joinWhenRestored);
  void join();

  return () => {
    document.removeEventListener("visibilitychange", joinWhenVisible);
    window.removeEventListener("pageshow", joinWhenRestored);
    endAttempt();
  };
}
