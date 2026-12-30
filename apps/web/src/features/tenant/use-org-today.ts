"use client";

import { useEffect, useEffectEvent, useState } from "react";
import { currentInstant, zonedDateString } from "@haccp/shared";
import { useOnShow } from "@/hooks/use-screen-visits";
import { elapsedClock } from "./elapsed-clock";
import { useOrgTimeZone } from "./use-org-timezone";

/** The organization's current day, right from the first paint of every showing. */
export function useOrgToday(readAt: string): {
  today: string;
  /** For handlers: the last render can be from before midnight. */
  readToday: () => string;
} {
  const timeZone = useOrgTimeZone();
  const [clock, setClock] = useState(() => ({
    readAt,
    openedAt: currentInstant(),
    now: null as Temporal.Instant | null,
  }));
  // A reload brings a new server time, which nothing has passed since.
  if (clock.readAt !== readAt) {
    setClock({ readAt, openedAt: currentInstant(), now: null });
  }

  const tick = () =>
    setClock((current) => ({ ...current, now: currentInstant() }));
  useOnShow(tick);
  const onTick = useEffectEvent(tick);
  useEffect(() => {
    const intervalId = window.setInterval(() => onTick(), 60_000);
    return () => window.clearInterval(intervalId);
  }, []);

  const dayAt = (now: Temporal.Instant) =>
    zonedDateString(elapsedClock(readAt, clock.openedAt, now), timeZone);

  return {
    today: dayAt(clock.now ?? clock.openedAt),
    readToday: () => dayAt(currentInstant()),
  };
}
