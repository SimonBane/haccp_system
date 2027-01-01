"use client";

import { zonedDateString } from "@haccp/shared";
import { useEffect, useEffectEvent, useState } from "react";
import { useOnShow } from "@/hooks/use-screen-visits";
import { serverClock } from "@/lib/server-clock";
import { useOrgTimeZone } from "./use-org-timezone";

/** The organization's current time and day, right from the first paint of every showing. */
export function useOrgToday(readAt: string): {
  now: Temporal.Instant;
  today: string;
  /** For handlers: the last render can be from before midnight. */
  readToday: () => string;
} {
  const timeZone = useOrgTimeZone();
  // The browser's first render must repeat what the server drew.
  const [now, setNow] = useState(() => Temporal.Instant.from(readAt));

  const tick = () => {
    serverClock.note(readAt);
    setNow(serverClock.now());
  };
  useOnShow(tick);
  const onTick = useEffectEvent(tick);
  useEffect(() => {
    const intervalId = window.setInterval(() => onTick(), 60_000);
    return () => window.clearInterval(intervalId);
  }, []);

  return {
    now,
    today: zonedDateString(now, timeZone),
    readToday: () => zonedDateString(serverClock.now(), timeZone),
  };
}
