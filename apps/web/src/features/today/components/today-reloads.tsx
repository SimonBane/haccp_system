"use client";

import { useTodayReloads } from "../hooks/use-today-reloads";

/** Mounted on every dashboard page, so a day loaded earlier hears of saves while Today is closed. */
export function TodayReloads() {
  useTodayReloads();
  return null;
}
