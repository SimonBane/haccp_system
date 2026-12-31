"use client";

import { useAuth } from "@clerk/nextjs";
import { liveTopic, type LiveEvent } from "@haccp/shared";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { env } from "@/env";
import { connectLive, type LiveStatus } from "@/lib/live/live-connection";
import {
  createLiveListeners,
  type LiveMessage,
} from "@/lib/live/live-listeners";

type LiveContextValue = {
  status: LiveStatus;
  listeners: ReturnType<typeof createLiveListeners>;
};

const LiveContext = createContext<LiveContextValue | null>(null);

export function LiveProvider({ children }: { children: ReactNode }) {
  const { userId, getToken } = useAuth();
  const [listeners] = useState(createLiveListeners);
  const [status, setStatus] = useState<LiveStatus>("disconnected");
  // Clerk's getToken can change between renders, which must not reconnect.
  const getTokenRef = useRef(getToken);

  useEffect(() => {
    getTokenRef.current = getToken;
  }, [getToken]);

  useEffect(() => {
    const url = env.NEXT_PUBLIC_SUPABASE_URL;
    const publishableKey = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
    if (!userId || !url || !publishableKey) {
      return;
    }

    const disconnect = connectLive({
      url,
      publishableKey,
      topic: liveTopic(userId),
      getToken: (options) => getTokenRef.current(options),
      onEvent: (event, payload) => listeners.receive(event, payload),
      onStatus: (next) => {
        setStatus(next);
        listeners.statusChanged(next);
      },
    });

    return () => {
      disconnect();
      setStatus("disconnected");
    };
  }, [userId, listeners]);

  const value = { status, listeners };

  return <LiveContext.Provider value={value}>{children}</LiveContext.Provider>;
}

function useLive(): LiveContextValue {
  const context = useContext(LiveContext);

  if (!context) {
    throw new Error("Live hooks must be used within a LiveProvider");
  }

  return context;
}

export function useLiveStatus(): LiveStatus {
  return useLive().status;
}

/** Runs on the event, and whenever the connection is joined: something may have been missed. */
export function useLiveEvent(
  event: LiveEvent,
  onEvent: (message: LiveMessage) => void,
): void {
  const { listeners } = useLive();
  const latest = useRef(onEvent);

  useEffect(() => {
    latest.current = onEvent;
  });

  useEffect(
    () => listeners.subscribe(event, (message) => latest.current(message)),
    [listeners, event],
  );
}
