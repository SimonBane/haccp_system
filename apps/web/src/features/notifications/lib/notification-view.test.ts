import type { NotificationResponse } from "@haccp/shared";
import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import bg from "../../../../messages/bg.json";
import en from "../../../../messages/en.json";
import {
  bellLabelValues,
  listView,
  notificationLocationName,
  relativeTimeNow,
  unreadBadge,
  visibleNotifications,
  withLocation,
} from "./notification-view.js";

function item(id: string, kind = "test"): NotificationResponse {
  return {
    id,
    kind,
    data: {},
    locationId: null,
    createdAt: "2026-01-15T09:00:00.000Z",
    readAt: null,
  };
}

describe("unreadBadge", () => {
  it.each([
    [0, null],
    [1, "1"],
    [99, "99"],
    [100, "99+"],
  ])("shows %i as %s", (count, expected) => {
    expect(unreadBadge(count)).toBe(expected);
  });
});

describe("bellLabelValues", () => {
  it.each([
    ["bg", 1, "Известия, 1 непрочетено"],
    ["bg", 2, "Известия, 2 непрочетени"],
    ["bg", 21, "Известия, 21 непрочетени"],
    ["bg", 100, "Известия, 99+ непрочетени"],
    ["en", 1, "Notifications, 1 unread"],
    ["en", 2, "Notifications, 2 unread"],
    ["en", 21, "Notifications, 21 unread"],
    ["en", 100, "Notifications, 99+ unread"],
  ] as const)("reads right in %s for %i", (locale, count, expected) => {
    const t = createTranslator({
      locale,
      messages: { bg, en }[locale],
      namespace: "Notifications",
    });

    expect(t("bellLabel", bellLabelValues(count))).toBe(expected);
  });
});

describe("visibleNotifications", () => {
  it("skips what this version can't show and keeps the order", () => {
    const rows = visibleNotifications(
      [item("c"), item("b", "from-a-newer-api"), item("a")],
      "en",
    );

    expect(rows.map((row) => [row.notification.id, row.title])).toEqual([
      ["c", "Test notification"],
      ["a", "Test notification"],
    ]);
  });
});

describe("listView", () => {
  const loaded = {
    isPending: false,
    isError: false,
    rowCount: 0,
    hasMore: false,
  };

  it.each([
    ["loading", { ...loaded, isPending: true }],
    ["error", { ...loaded, isError: true }],
    ["empty", loaded],
    ["rows", { ...loaded, rowCount: 1 }],
  ])("is %s", (expected, state) => {
    expect(listView(state)).toBe(expected);
  });

  it("is not empty while more can be loaded, though nothing loaded can be shown", () => {
    expect(listView({ ...loaded, hasMore: true })).toBe("rows");
  });
});

describe("notificationLocationName", () => {
  const shop = { id: "shop", name: "Main shop" };
  const annex = { id: "annex", name: "Annex" };

  it("names the location for someone with several", () => {
    expect(
      notificationLocationName(
        { multipleLocationsEnabled: true },
        [shop, annex],
        "shop",
      ),
    ).toBe("Main shop");
  });

  it.each([
    ["the organization uses one", false, [shop, annex], "shop"],
    ["there is only one", true, [shop], "shop"],
    ["the person can't access it", true, [shop, annex], "other"],
    ["the notification has none", true, [shop, annex], null],
  ])(
    "is null when %s",
    (_, multipleLocationsEnabled, locations, locationId) => {
      expect(
        notificationLocationName(
          { multipleLocationsEnabled },
          locations,
          locationId,
        ),
      ).toBeNull();
    },
  );
});

describe("withLocation", () => {
  it("starts the text with the location when there is one", () => {
    expect(withLocation("Body", "Annex")).toBe("Annex · Body");
    expect(withLocation("Body", null)).toBe("Body");
  });
});

describe("relativeTimeNow", () => {
  const now = Temporal.Instant.from("2026-01-15T10:00:00.000Z");

  it.each([
    ["59 seconds old", "2026-01-15T09:59:01.000Z"],
    ["newer than the last tick", "2026-01-15T10:00:40.000Z"],
  ])("counts from the notification itself when it is %s", (_, createdAt) => {
    expect(relativeTimeNow(Temporal.Instant.from(createdAt), now)).toEqual(
      Temporal.Instant.from(createdAt),
    );
  });

  it("counts from now when it is a minute old", () => {
    expect(
      relativeTimeNow(Temporal.Instant.from("2026-01-15T09:59:00.000Z"), now),
    ).toEqual(now);
  });
});
