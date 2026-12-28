import { describe, expect, it } from "vitest";
import { afterSaving, firstOpen } from "./item-order";
import type { TodayCheck, TodayGroup } from "./today-day";

function group(items: Record<string, boolean>): TodayGroup {
  const checks = Object.entries(items).map(
    ([key, isDone]) => ({ key, isDone }) as TodayCheck,
  );
  return { key: "group", checks } as TodayGroup;
}

const none: ReadonlySet<string> = new Set();

describe("firstOpen", () => {
  it("is the first unfilled item, past the given one", () => {
    const items = group({ a: true, b: false, c: false });

    expect(firstOpen(items)).toBe("b");
    expect(firstOpen(items, "b")).toBe("c");
    expect(firstOpen(group({ a: true }))).toBeNull();
  });
});

describe("afterSaving", () => {
  it("goes to the next unfilled item", () => {
    expect(
      afterSaving(group({ a: false, b: true, c: false }), none, "a"),
    ).toMatchObject({ next: "c", isComplete: false });
  });

  it("is complete once every other item has a record", () => {
    expect(afterSaving(group({ a: false, b: true }), none, "a")).toMatchObject({
      next: null,
      isComplete: true,
    });
  });

  it("waits for another item that is still being saved", () => {
    // Marked as done before the API has answered, so it may still fail.
    expect(
      afterSaving(group({ a: true, b: true }), new Set(["a", "b"]), "a"),
    ).toMatchObject({ next: null, isComplete: false });
  });

  it("is complete at the second of two saves that end together", () => {
    const items = group({ a: true, b: true });
    const first = afterSaving(items, new Set(["a", "b"]), "a");

    // Nothing has been drawn in between, so the group is the same.
    expect(afterSaving(items, first.saving, "b").isComplete).toBe(true);
  });
});
