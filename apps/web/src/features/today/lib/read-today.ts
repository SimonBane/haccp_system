import { todayResponseSchema, type TodayResponse } from "@haccp/shared";
import type { useAuthenticatedFetch } from "@/lib/api/client";
import { locationScopedPath } from "@/lib/api/paths";
import { withTimeLimit } from "@/lib/api/time-limit";

/** Longer than a save's: a slow first load should still succeed. */
export const READ_TIME_LIMIT_MS = 30_000;

type FetchJson = ReturnType<typeof useAuthenticatedFetch>["fetchJson"];

/** A read that never ends would hold back every later reload, so it gives up. */
export function readToday(
  fetchJson: FetchJson,
  locationId: string,
  date: string,
): Promise<TodayResponse> {
  return withTimeLimit(READ_TIME_LIMIT_MS, "The read took too long", (signal) =>
    fetchJson(
      `${locationScopedPath(locationId, "today")}?date=${encodeURIComponent(date)}`,
      todayResponseSchema,
      { signal },
    ),
  );
}
