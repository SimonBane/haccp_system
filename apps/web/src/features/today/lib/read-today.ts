import { todayResponseSchema, type TodayResponse } from "@haccp/shared";
import type { useAuthenticatedFetch } from "@/lib/api/client";
import { locationScopedPath } from "@/lib/api/paths";
import { withReadLimit } from "@/lib/api/read-limit";

type FetchJson = ReturnType<typeof useAuthenticatedFetch>["fetchJson"];

export function readToday(
  fetchJson: FetchJson,
  locationId: string,
  date: string,
): Promise<TodayResponse> {
  return withReadLimit((signal) =>
    fetchJson(
      `${locationScopedPath(locationId, "today")}?date=${encodeURIComponent(date)}`,
      todayResponseSchema,
      { signal },
    ),
  );
}
