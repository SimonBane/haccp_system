import type { LiveEvent } from "@haccp/shared";
import type { LiveStatus } from "@/lib/live/live-connection";

/** Null when the connection was joined: anything may have been missed. */
export type LiveMessage = { payload: unknown } | null;

type Listener = (message: LiveMessage) => void;
type Subscription = { event: LiveEvent; listener: Listener };

export function createLiveListeners() {
  const subscriptions = new Set<Subscription>();

  return {
    subscribe(event: LiveEvent, listener: Listener): () => void {
      const subscription = { event, listener };
      subscriptions.add(subscription);
      return () => {
        subscriptions.delete(subscription);
      };
    },
    receive(event: LiveEvent, payload: unknown): void {
      for (const subscription of subscriptions) {
        if (subscription.event === event) {
          subscription.listener({ payload });
        }
      }
    },
    statusChanged(status: LiveStatus): void {
      // Anything may have changed before the join, so every listener looks again.
      if (status === "connected") {
        for (const subscription of subscriptions) {
          subscription.listener(null);
        }
      }
    },
  };
}
