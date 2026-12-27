import {
  renderNotification,
  type AppLocale,
  type LocationResponse,
  type NotificationResponse,
} from "@haccp/shared";
import { hasMultipleLocations } from "@/features/tenant/lib/multiple-locations";

const HIGHEST_SHOWN_COUNT = 99;
const MINUTE_MS = 60_000;

export type VisibleNotification = {
  notification: NotificationResponse;
  title: string;
  body: string;
};

/** Null when there is nothing unread. */
export function unreadBadge(count: number): string | null {
  if (count === 0) {
    return null;
  }
  return count > HIGHEST_SHOWN_COUNT ? `${HIGHEST_SHOWN_COUNT}+` : `${count}`;
}

/** `count` picks the word, `shown` is what the badge shows. */
export function bellLabelValues(count: number) {
  return { count, shown: unreadBadge(count) ?? "0" };
}

/** Without the ones a newer API sent and this version can't show. */
export function visibleNotifications(
  items: NotificationResponse[],
  locale: AppLocale,
): VisibleNotification[] {
  return items.flatMap((notification) => {
    const text = renderNotification(
      notification.kind,
      notification.data,
      locale,
    );
    return text ? [{ notification, ...text }] : [];
  });
}

export function listView({
  isPending,
  isError,
  rowCount,
  hasMore,
}: {
  isPending: boolean;
  isError: boolean;
  rowCount: number;
  hasMore: boolean;
}): "loading" | "error" | "empty" | "rows" {
  if (isPending) return "loading";
  if (isError) return "error";
  return rowCount === 0 && !hasMore ? "empty" : "rows";
}

export function notificationLocationName(
  organization: { multipleLocationsEnabled: boolean },
  locations: readonly Pick<LocationResponse, "id" | "name">[],
  locationId: string | null,
): string | null {
  if (!hasMultipleLocations(organization, locations)) {
    return null;
  }
  return locations.find(({ id }) => id === locationId)?.name ?? null;
}

/** For where the location has no line of its own. The API's pushes read the same. */
export function withLocation(
  body: string,
  locationName: string | null,
): string {
  return locationName ? `${locationName} · ${body}` : body;
}

/** The clock ticks once a minute, so anything younger reads "now" instead of a frozen "in 20 seconds". */
export function relativeTimeNow(
  createdAt: Temporal.Instant,
  now: Temporal.Instant,
): Temporal.Instant {
  return now.epochMilliseconds - createdAt.epochMilliseconds < MINUTE_MS
    ? createdAt
    : now;
}
