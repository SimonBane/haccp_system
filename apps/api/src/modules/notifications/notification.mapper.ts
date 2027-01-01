import type { NotificationResponse } from "@haccp/shared";
import { instantToIso } from "@haccp/shared";
import type { Notification } from "../../core/db/schema/notifications.js";

export function toNotificationResponse(
  notification: Notification,
): NotificationResponse {
  return {
    id: notification.id,
    kind: notification.kind,
    // jsonb is untyped here; notify() parsed it with the kind's schema before the insert.
    data: notification.data as NotificationResponse["data"],
    locationId: notification.locationId,
    createdAt: instantToIso(notification.createdAt),
    readAt: notification.readAt ? instantToIso(notification.readAt) : null,
  };
}
