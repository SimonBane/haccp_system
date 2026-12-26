import {
  isNotificationKind,
  NOTIFICATION_KIND,
  type NotificationKind,
  type NotificationResponse,
} from "@haccp/shared";

const NOTIFICATION_PAGES: Record<NotificationKind, string> = {
  [NOTIFICATION_KIND.TEST]: "/dashboard",
  [NOTIFICATION_KIND.CHECK_REMINDER]: "/dashboard",
};

/** Null for a kind this version doesn't know. */
export function notificationHref(
  notification: NotificationResponse,
): string | null {
  return isNotificationKind(notification.kind)
    ? NOTIFICATION_PAGES[notification.kind]
    : null;
}
