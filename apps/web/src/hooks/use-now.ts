"use client";

import { useEffect, useState } from "react";

/**
 * A null interval stops the clock. Text drawn on the server needs `initialNow`, the server's
 * time: the browser's first render must repeat it.
 */
export function useNow(
  intervalMs: number | null = 60_000,
  initialNow?: Date,
): Date {
  const [now, setNow] = useState(() => initialNow ?? new Date());

  useEffect(() => {
    if (intervalMs === null) return;

    const tick = () => setNow(new Date());
    const firstTickId = initialNow ? window.setTimeout(tick) : undefined;
    const intervalId = window.setInterval(tick, intervalMs);

    return () => {
      window.clearTimeout(firstTickId);
      window.clearInterval(intervalId);
    };
  }, [intervalMs, initialNow]);

  return now;
}
