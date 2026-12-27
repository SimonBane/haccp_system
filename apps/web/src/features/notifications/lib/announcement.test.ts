import type { NotificationResponse } from "@haccp/shared";
import { describe, expect, it } from "vitest";
import { announcement, newArrivals } from "./announcement.js";

function item(id: string, readAt: string | null = null): NotificationResponse {
  return {
    id,
    kind: "test",
    data: {},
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
  const atTheDesk = {
    isMobile: false,
    pushOn: false,
    pageVisible: true,
    quiet: false,
  };

  it.each([
    { change: { isMobile: true }, expected: "none" },
    { change: { pushOn: true }, expected: "none" },
    { change: { pageVisible: false }, expected: "none" },
    { change: { quiet: true }, expected: "none" },
    { change: {}, expected: "toast" },
  ])("is $expected with $change", ({ change, expected }) => {
    expect(announcement({ ...atTheDesk, ...change })).toBe(expected);
  });
});
