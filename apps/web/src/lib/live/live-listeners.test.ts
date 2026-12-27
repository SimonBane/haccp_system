import { LIVE_EVENT } from "@haccp/shared";
import { describe, expect, it, vi } from "vitest";
import { createLiveListeners } from "./live-listeners.js";

function subscribed() {
  const listeners = createLiveListeners();
  const onEvent = vi.fn();
  const unsubscribe = listeners.subscribe(LIVE_EVENT.NOTIFICATIONS, onEvent);
  return { listeners, onEvent, unsubscribe };
}

describe("live listeners", () => {
  it("calls a listener on its event", () => {
    const { listeners, onEvent } = subscribed();

    listeners.receive(LIVE_EVENT.NOTIFICATIONS);

    expect(onEvent).toHaveBeenCalledOnce();
  });

  it("calls it every time the connection is joined, not when it is lost", () => {
    const { listeners, onEvent } = subscribed();

    listeners.statusChanged("connected");
    listeners.statusChanged("disconnected");
    listeners.statusChanged("connected");

    expect(onEvent).toHaveBeenCalledTimes(2);
  });

  it("leaves an unsubscribed listener alone", () => {
    const { listeners, onEvent, unsubscribe } = subscribed();

    unsubscribe();
    listeners.receive(LIVE_EVENT.NOTIFICATIONS);
    listeners.statusChanged("connected");

    expect(onEvent).not.toHaveBeenCalled();
  });
});
