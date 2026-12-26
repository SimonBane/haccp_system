import type { NotificationResponse } from "@haccp/shared";
import { describe, expect, it } from "vitest";
import { announcement, newArrivals } from "./announcement.js";

function item(id: string, readAt: string | null = null): NotificationResponse {
  return {
    id,
    kind: "check_reminder",
    data: { scheduledTime: "09:00", checkNames: ["Cleaning"] },
    locationId: null,
    createdAt: "2026-01-15T09:00:00.000Z",
    readAt,
  };
}

describe("newArrivals", () => {
  it("finds nothing new on the first load", () => {
    expect(newArrivals(undefined, [item("b"), item("a")])).toEqual([]);
  });

  it("finds all unread ones after an inbox that was empty", () => {
    const items = [item("b"), item("a", "2026-01-15T10:00:00.000Z")];

    expect(newArrivals(null, items).map(({ id }) => id)).toEqual(["b"]);
  });

  it("finds unread ones above the last newest, and not older pages", () => {
    const items = [
      item("d"),
      item("c", "2026-01-15T10:00:00.000Z"),
      item("b"),
      item("last-newest"),
      item("older"),
    ];

    expect(newArrivals("last-newest", items).map(({ id }) => id)).toEqual([
      "d",
      "b",
    ]);
  });

  it("treats nothing as new when the last newest is gone", () => {
    expect(newArrivals("gone", [item("a"), item("b")])).toEqual([]);
  });
});

describe("announcement", () => {
  it.each([
    { isMobile: true, pushOn: false, pageVisible: true, expected: "none" },
    { isMobile: false, pushOn: true, pageVisible: true, expected: "none" },
    { isMobile: false, pushOn: false, pageVisible: false, expected: "none" },
    { isMobile: false, pushOn: false, pageVisible: true, expected: "toast" },
  ])(
    "is $expected with isMobile $isMobile, pushOn $pushOn, pageVisible $pageVisible",
    ({ expected, ...input }) => {
      expect(announcement(input)).toBe(expected);
    },
  );
});
