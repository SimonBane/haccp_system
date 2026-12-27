"use client";

import { useEffect, useState } from "react";
import { currentInstant } from "@haccp/shared";

/**
 * A null interval stops the clock. Text drawn on the server needs `initialNow`, the server's
 * time: the browser's first render must repeat it.
 */
export function useNow(
  intervalMs: number | null = 60_000,
  initialNow?: string,
): Temporal.Instant {
  const [now, setNow] = useState(() =>
    initialNow ? Temporal.Instant.from(initialNow) : currentInstant(),
  );

  useEffect(() => {
    if (intervalMs === null) return;

    const tick = () => setNow(currentInstant());
    const firstTickId = initialNow ? window.setTimeout(tick) : undefined;
    const intervalId = window.setInterval(tick, intervalMs);

    return () => {
      window.clearTimeout(firstTickId);
      window.clearInterval(intervalId);
    };
  }, [intervalMs, initialNow]);

  return now;
}
