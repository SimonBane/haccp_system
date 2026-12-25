import {
  NOTIFICATION_KIND_VALUES,
  type NotificationResponse,
} from "@haccp/shared";
import { describe, expect, it } from "vitest";
import { notificationHref } from "./notification-links.js";

function notification(kind: string): NotificationResponse {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    kind,
    data: {},
    locationId: null,
    createdAt: "2026-01-15T10:00:00.000Z",
    readAt: null,
  };
}

describe("notificationHref", () => {
  it("has a page for every kind", () => {
    for (const kind of NOTIFICATION_KIND_VALUES) {
      expect(notificationHref(notification(kind))).toMatch(/^\//);
    }
  });

  it.each(["from-a-newer-api", "toString"])(
    "has no page for an unknown kind (%s)",
    (kind) => {
      expect(notificationHref(notification(kind))).toBeNull();
    },
  );
});
