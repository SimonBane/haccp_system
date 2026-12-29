import { describe, expect, it } from "vitest";
import {
  pinnedSelection,
  selectionExists,
  type Selection,
} from "./panel-selection";
import type { TodayDay, TodayEntry, TodayGroup } from "./today-day";

function group(key: string, overrides: Partial<TodayGroup> = {}): TodayGroup {
  return {
    key,
    checkScheduleId: key,
    title: `Check ${key}`,
    scheduledTime: "08:00",
    form: null,
    checks: [],
    doneCount: 0,
    isComplete: false,
    hasDeviation: false,
    isLate: false,
    isLocked: false,
    window: null,
    completedAt: null,
    completedBy: null,
    ...overrides,
  };
}

function entry(key: string): TodayEntry {
  return {
    key,
    checkItem: { title: `Entry ${key}` } as TodayEntry["checkItem"],
    form: null,
    isDeviation: false,
  };
}

function today(lists: Partial<TodayDay> = {}): TodayDay {
  return {
    date: "2026-01-15",
    isToday: true,
    isFuture: false,
    todo: [],
    later: [],
    done: [],
    entries: [],
    total: 0,
    doneCount: 0,
    deviationCount: 0,
    ...lists,
  };
}

describe("pinnedSelection", () => {
  it("keeps the check it opened after a colleague finishes it", () => {
    const pinned = pinnedSelection(
      today({ todo: [group("a"), group("b")] }),
      null,
    );
    expect(pinned).toEqual({ type: "group", key: "a", title: "Check a" });

    const finished = today({
      todo: [group("b")],
      done: [group("a", { isComplete: true })],
    });
    expect(pinnedSelection(finished, pinned)).toBe(pinned);
  });

  it("keeps an entry that is still there", () => {
    const pinned = pinnedSelection(today({ entries: [entry("e")] }), null);
    expect(pinned).toEqual({ type: "entry", key: "e", title: "Entry e" });

    const day = today({ todo: [group("a")], entries: [entry("e")] });
    expect(pinnedSelection(day, pinned)).toBe(pinned);
  });

  it("opens the first check when the pinned one is gone", () => {
    const pinned: Selection = { type: "group", key: "gone", title: "Gone" };
    const day = today({
      later: [group("locked", { isLocked: true }), group("open")],
      done: [group("done", { isComplete: true })],
    });

    expect(pinnedSelection(day, pinned)).toMatchObject({ key: "open" });
  });

  it("returns null, twice, for an empty day", () => {
    const first = pinnedSelection(today(), null);

    expect(first).toBeNull();
    expect(pinnedSelection(today(), first)).toBeNull();
  });
});

describe("selectionExists", () => {
  it("looks for a check and an entry in their own lists", () => {
    const day = today({ todo: [group("a")], entries: [entry("e")] });

    expect(selectionExists(day, { type: "group", key: "a", title: "" })).toBe(
      true,
    );
    expect(selectionExists(day, { type: "group", key: "e", title: "" })).toBe(
      false,
    );
    expect(selectionExists(day, { type: "entry", key: "e", title: "" })).toBe(
      true,
    );
    expect(selectionExists(day, { type: "entry", key: "a", title: "" })).toBe(
      false,
    );
  });

  it("never takes the log panel as gone", () => {
    expect(selectionExists(today(), { type: "log" })).toBe(true);
  });
});
