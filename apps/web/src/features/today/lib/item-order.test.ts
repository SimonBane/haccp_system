import type { FormDefinition, TodayCheckItem } from "@haccp/shared";
import { describe, expect, it } from "vitest";
import { afterSaving, clashingKeys, firstOpen } from "./item-order";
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

    expect(firstOpen(items, none)).toBe("b");
    expect(firstOpen(items, none, "b")).toBe("c");
    expect(firstOpen(group({ a: true }), none)).toBeNull();
  });

  it("counts an item with an open choice, though it has a record", () => {
    const items = group({ a: true, b: true, c: false });

    expect(firstOpen(items, new Set(["b"]))).toBe("b");
    expect(firstOpen(items, new Set(["b"]), "b")).toBe("c");
  });
});

describe("afterSaving", () => {
  it("goes to the next unfilled item", () => {
    expect(
      afterSaving(
        group({ a: false, b: true, c: false }),
        { saving: none, clashing: none },
        "a",
      ),
    ).toMatchObject({ next: "c", isComplete: false });
  });

  it("is complete once every other item has a record", () => {
    expect(
      afterSaving(
        group({ a: false, b: true }),
        { saving: none, clashing: none },
        "a",
      ),
    ).toMatchObject({
      next: null,
      isComplete: true,
    });
  });

  it("waits for another item that is still being saved", () => {
    // Marked as done before the API has answered, so it may still fail.
    expect(
      afterSaving(
        group({ a: true, b: true }),
        { saving: new Set(["a", "b"]), clashing: none },
        "a",
      ),
    ).toMatchObject({ next: null, isComplete: false });
  });

  it("is complete at the second of two saves that end together", () => {
    const items = group({ a: true, b: true });
    const first = afterSaving(
      items,
      { saving: new Set(["a", "b"]), clashing: none },
      "a",
    );

    // Nothing has been drawn in between, so the group is the same.
    expect(
      afterSaving(items, { saving: first.saving, clashing: none }, "b")
        .isComplete,
    ).toBe(true);
  });

  it("goes to an open choice instead of calling the check complete", () => {
    expect(
      afterSaving(
        group({ a: true, b: true }),
        { saving: none, clashing: new Set(["b"]) },
        "a",
      ),
    ).toMatchObject({ next: "b", isComplete: false });
  });

  it("is complete once the last open choice was replaced", () => {
    expect(
      afterSaving(
        group({ a: true, b: true }),
        { saving: none, clashing: new Set(["a"]) },
        "a",
      ),
    ).toMatchObject({ next: null, isComplete: true });
  });
});

describe("clashingKeys", () => {
  const definition: FormDefinition = {
    correctiveAction: "off",
    fields: [
      {
        id: "note",
        type: "text",
        label: "Note",
        required: false,
        multiline: false,
      },
    ],
  };
  const checks = ["a", "b", "c"].map(
    (key) =>
      ({
        key,
        isDone: true,
        checkItem: {
          recordState: "active",
          completedAt: "2026-01-15T07:10:00.000Z",
          values: { note: { type: "text", value: "theirs" } },
          corrective: null,
          resolvedLimits: {},
        } as unknown as TodayCheckItem,
      }) as TodayCheck,
  );
  const typed = (value: string) => ({
    values: { note: { type: "text" as const, value } },
    answerIds: [],
    note: "",
    scope: "site|2026-01-15",
    groupKey: "group",
    base: null,
  });

  it("names the items where a colleague's record differs from what I typed", () => {
    expect(
      clashingKeys({ checks } as TodayGroup, definition, ",", {
        drafts: { a: typed("mine"), b: typed("theirs") },
        saving: none,
      }),
    ).toEqual(new Set(["a"]));
  });

  it("leaves out an item that is being saved", () => {
    expect(
      clashingKeys({ checks } as TodayGroup, definition, ",", {
        drafts: { a: typed("mine") },
        saving: new Set(["a"]),
      }),
    ).toEqual(none);
  });
});
