import type { LiveEvent } from "@haccp/shared";
import type { LiveStatus } from "@/lib/live/live-connection";

type Subscription = { event: LiveEvent; listener: () => void };

export function createLiveListeners() {
  const subscriptions = new Set<Subscription>();

  return {
    subscribe(event: LiveEvent, listener: () => void): () => void {
      const subscription = { event, listener };
      subscriptions.add(subscription);
      return () => {
        subscriptions.delete(subscription);
      };
    },
    receive(event: LiveEvent): void {
      for (const subscription of subscriptions) {
        if (subscription.event === event) {
          subscription.listener();
        }
      }
    },
    statusChanged(status: LiveStatus): void {
      // Anything may have changed before the join, so every listener looks again.
      if (status === "connected") {
        for (const subscription of subscriptions) {
          subscription.listener();
        }
      }
    },
  };
}
