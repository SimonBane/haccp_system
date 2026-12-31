"use client";

import { useEffect, useState } from "react";
import { currentInstant } from "@haccp/shared";

/** A null interval stops the clock. */
export function useNow(intervalMs: number | null = 60_000): Temporal.Instant {
  const [now, setNow] = useState(() => currentInstant());

  useEffect(() => {
    if (intervalMs === null) return;

    const intervalId = window.setInterval(
      () => setNow(currentInstant()),
      intervalMs,
    );
    return () => window.clearInterval(intervalId);
  }, [intervalMs]);

  return now;
}
