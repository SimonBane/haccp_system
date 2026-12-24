import type { NotificationResponse } from "@haccp/shared";
import { describe, expect, it } from "vitest";
import {
  listView,
  notificationLocationName,
  relativeTimeNow,
  unreadBadge,
  visibleNotifications,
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

  it("names the location when the organization uses several", () => {
    expect(
      notificationLocationName(
        { multipleLocationsEnabled: true },
        [shop],
        "shop",
      ),
    ).toBe("Main shop");
  });

  it.each([
    ["the organization uses one", false, "shop"],
    ["the person can't access it", true, "other"],
    ["the notification has none", true, null],
  ])("is null when %s", (_, multipleLocationsEnabled, locationId) => {
    expect(
      notificationLocationName(
        { multipleLocationsEnabled },
        [shop],
        locationId,
      ),
    ).toBeNull();
  });
});

describe("relativeTimeNow", () => {
  const now = new Date("2026-01-15T10:00:00.000Z");

  it.each([
    ["59 seconds old", "2026-01-15T09:59:01.000Z"],
    ["newer than the last tick", "2026-01-15T10:00:40.000Z"],
  ])("counts from the notification itself when it is %s", (_, createdAt) => {
    expect(relativeTimeNow(new Date(createdAt), now)).toEqual(
      new Date(createdAt),
    );
  });

  it("counts from now when it is a minute old", () => {
    expect(relativeTimeNow(new Date("2026-01-15T09:59:00.000Z"), now)).toEqual(
      now,
    );
  });
});
