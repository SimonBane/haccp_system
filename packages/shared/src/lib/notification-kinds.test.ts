import { describe, expect, it } from "vitest";
import { z, ZodError } from "zod";
import { notificationListResponseSchema } from "../schemas/notification.js";
import {
  defineKind,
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
    // As the database gives it back.
    const stored: unknown = JSON.parse(JSON.stringify(SAMPLES[kind]));
    const bg = renderNotification(kind, stored, "bg");
    const en = renderNotification(kind, stored, "en");

    for (const text of [bg, en]) {
      expect(text?.title).toBeTruthy();
      expect(text?.body).toBeTruthy();
    }
    expect(bg?.title).not.toBe(en?.title);
    expect(bg?.body).not.toBe(en?.body);
  });

  // The typecheck is the test: an unused @ts-expect-error fails it.
  it("only takes data that is the same after being stored as JSON", () => {
    const text = () => ({ title: "title", body: "body" });
    const rest = { pushLifetimeMinutes: 1, texts: { bg: text, en: text } };

    defineKind({
      ...rest,
      data: z.object({
        name: z.string(),
        note: z.string().optional(),
        check: z.object({ id: z.string(), times: z.array(z.number()) }),
      }),
    });
    defineKind({
      ...rest,
      // @ts-expect-error a date comes back from the database as a string
      data: z.object({ at: z.date() }),
    });
    defineKind({
      ...rest,
      // @ts-expect-error the list response takes only an object
      data: z.array(z.string()),
    });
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
