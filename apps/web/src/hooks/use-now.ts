"use client";

import { useEffect, useState } from "react";

/** A null interval stops the clock. */
export function useNow(intervalMs: number | null = 60_000): Date {
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    if (intervalMs === null) return;

    const intervalId = window.setInterval(() => {
      setNow(new Date());
    }, intervalMs);

    return () => window.clearInterval(intervalId);
  }, [intervalMs]);

  return now;
}
