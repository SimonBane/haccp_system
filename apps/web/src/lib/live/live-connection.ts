import { LIVE_EVENT, type LiveEvent } from "@haccp/shared";
import {
  REALTIME_SUBSCRIBE_STATES,
  RealtimeClient,
  type RealtimeChannel,
} from "@supabase/realtime-js";
import { getLiveToken, type GetToken } from "@/lib/live/live-token";

const RETRY_DELAYS_MS = [1_000, 2_000, 5_000, 10_000];
const LONGEST_RETRY_DELAY_MS = 30_000;
const LONGEST_TIMER_MS = 2 ** 31 - 1;

export type LiveStatus = "connected" | "disconnected";

type ConnectLiveOptions = {
  url: string;
  publishableKey: string;
  topic: string;
  getToken: GetToken;
  onEvent: (event: LiveEvent) => void;
  onStatus: (status: LiveStatus) => void;
};

function isLiveEvent(event: string): event is LiveEvent {
  return (Object.values(LIVE_EVENT) as string[]).includes(event);
}

function socketUrl(url: string): string {
  return new URL("/realtime/v1", url).href.replace(/^http/, "ws");
}

export function connectLive({
  url,
  publishableKey,
  topic,
  getToken,
  onEvent,
  onStatus,
}: ConnectLiveOptions): () => void {
  const client = new RealtimeClient(socketUrl(url), {
    params: { apikey: publishableKey },
    accessToken: () => getLiveToken(getToken),
    // Browsers slow a hidden tab's timers below the heartbeat.
    worker: true,
    // The library stops reconnecting in a hidden tab, so join() does it and the library never should.
    reconnectAfterMs: () => LONGEST_TIMER_MS,
  });

  let channel: RealtimeChannel | null = null;
  let status: LiveStatus | null = null;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let failedAttempts = 0;
  let closed = false;

  function report(next: LiveStatus) {
    if (next !== status) {
      status = next;
      onStatus(next);
    }
  }

  function leaveChannel() {
    const left = channel;
    channel = null;
    if (left) {
      // Leaving also cancels the library's own rejoin, so only one of us retries.
      void client.removeChannel(left);
    }
    // The library sends what it queued while offline, so old joins would pile up.
    client.sendBuffer.length = 0;
  }

  async function closeSocket() {
    // On a closing socket this would only cancel the cleanup the library has already planned.
    if (!client.isDisconnecting()) {
      await client.disconnect();
    }
  }

  function retryLater() {
    leaveChannel();
    const delay = RETRY_DELAYS_MS[failedAttempts] ?? LONGEST_RETRY_DELAY_MS;
    failedAttempts += 1;
    retryTimer = setTimeout(() => void join(), delay);
    report("disconnected");
  }

  async function join() {
    retryTimer = null;

    if (!client.isConnected()) {
      // Subscribing opens a new socket only once the old one is gone.
      await closeSocket();
    }
    const token = await getLiveToken(getToken).catch(() => null);
    if (token) {
      await client.setAuth(token);
    }
    if (closed) {
      return;
    }
    if (!token || client.isDisconnecting()) {
      retryLater();
      return;
    }

    const joining = client.channel(topic, { config: { private: true } });
    channel = joining;
    joining
      .on("broadcast", { event: "*" }, ({ event }) => {
        if (isLiveEvent(event)) {
          onEvent(event);
        }
      })
      .subscribe((result) => {
        if (channel !== joining) {
          return;
        }
        if (result === REALTIME_SUBSCRIBE_STATES.SUBSCRIBED) {
          failedAttempts = 0;
          report("connected");
        } else {
          retryLater();
        }
      });
  }

  function joinWhenVisible() {
    if (document.visibilityState === "visible" && retryTimer) {
      clearTimeout(retryTimer);
      void join();
    }
  }

  document.addEventListener("visibilitychange", joinWhenVisible);
  void join();

  return () => {
    closed = true;
    document.removeEventListener("visibilitychange", joinWhenVisible);
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    leaveChannel();
    void closeSocket();
  };
}
