import { describe, expect, it } from "vitest";
import { ZodError } from "zod";
import { notificationListResponseSchema } from "../schemas/notification.js";
import {
  NOTIFICATION_KIND,
  NOTIFICATION_KIND_VALUES,
  notificationPushLifetimeMinutes,
  parseNotificationData,
  renderNotification,
  type NotificationData,
  type NotificationKind,
} from "./notification-kinds.js";

const SAMPLES: { [K in NotificationKind]: NotificationData<K> } = {
  test: {},
};

describe("notification kinds", () => {
  it.each(NOTIFICATION_KIND_VALUES)("%s has text in both languages", (kind) => {
    const bg = renderNotification(kind, SAMPLES[kind], "bg");
    const en = renderNotification(kind, SAMPLES[kind], "en");

    for (const text of [bg, en]) {
      expect(text?.title).toBeTruthy();
      expect(text?.body).toBeTruthy();
    }
    expect(bg?.title).not.toBe(en?.title);
    expect(bg?.body).not.toBe(en?.body);
  });

  it.each(["later_kind", "constructor", "toString", "__proto__"])(
    "returns null for a kind this version doesn't know: %s",
    (kind) => {
      expect(renderNotification(kind, {}, "bg")).toBeNull();
    },
  );

  it("returns null when the data doesn't fit the kind", () => {
    expect(renderNotification("test", "oops", "bg")).toBeNull();
  });

  it("refuses to parse data that doesn't fit the kind", () => {
    expect(() => parseNotificationData(NOTIFICATION_KIND.TEST, "oops")).toThrow(
      ZodError,
    );
  });

  it("keeps a test push for an hour", () => {
    expect(notificationPushLifetimeMinutes(NOTIFICATION_KIND.TEST)).toBe(60);
  });

  it("accepts an unknown kind in a list response", () => {
    const response = {
      items: [
        {
          id: "0199a1b2-0000-7000-8000-000000000001",
          kind: "later_kind",
          data: { checkName: "Fridge" },
          locationId: null,
          createdAt: "2026-12-24T08:00:00.000Z",
          readAt: null,
        },
      ],
      unreadCount: 1,
      nextCursor: null,
    };

    expect(notificationListResponseSchema.parse(response)).toEqual(response);
  });
});
