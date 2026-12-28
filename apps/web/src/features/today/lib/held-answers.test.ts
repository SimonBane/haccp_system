import type { TodayCheckItem } from "@haccp/shared";
import { describe, expect, it } from "vitest";
import type { EntryDraft } from "./entry-draft";
import {
  hasDraftIn,
  holdDrafts,
  settleHeld,
  type HeldState,
} from "./held-answers";
import type { TodayCheck, TodayDay } from "./today-day";

const FIRST = "2026-01-15T05:10:00.000Z";
const SECOND = "2026-01-15T06:20:00.000Z";

function check(key: string, completedAt: string | null): TodayCheck {
  return {
    key,
    checkItem: {
      recordState: completedAt ? "active" : "none",
      completedAt,
      values: null,
      corrective: null,
    } as unknown as TodayCheckItem,
    status: completedAt ? "completed" : "pending",
    isDone: completedAt !== null,
    isDeviation: false,
  };
}

const draft = (note: string): EntryDraft => ({
  values: {},
  answerIds: [],
  note,
});

const place = { scope: "site|2026-01-15", groupKey: "group" };

describe("holdDrafts", () => {
  it("starts from the record on screen", () => {
    const drafts = holdDrafts({}, place, [
      { check: check("a", FIRST), draft: draft("typed") },
      { check: check("b", null), draft: draft("") },
    ]);

    expect(drafts.a).toMatchObject({
      ...place,
      note: "typed",
      base: { recordedAt: FIRST },
    });
    expect(drafts.b?.base).toBeNull();
  });

  it("keeps the record typing began from when a colleague's arrives", () => {
    const before = holdDrafts({}, place, [
      { check: check("a", FIRST), draft: draft("one") },
      { check: check("b", null), draft: draft("other") },
    ]);
    const after = holdDrafts(before, place, [
      { check: check("a", SECOND), draft: draft("two") },
    ]);

    expect(after.a).toMatchObject({
      note: "two",
      base: { recordedAt: FIRST },
    });
    expect(after.b).toBe(before.b);
  });

  it("keeps the starting record when a held draft is passed back changed", () => {
    const before = holdDrafts({}, place, [
      { check: check("a", null), draft: draft("one") },
    ]);
    const after = holdDrafts(before, place, [
      { check: check("a", FIRST), draft: { ...before.a, note: "two" } },
    ]);

    expect(after.a).toMatchObject({ note: "two", base: null });
  });
});

describe("hasDraftIn", () => {
  it("counts only this check's drafts, on this day", () => {
    const drafts = holdDrafts({}, place, [
      { check: check("a", null), draft: draft("typed") },
    ]);

    expect(hasDraftIn(drafts, place)).toBe(true);
    expect(hasDraftIn(drafts, { ...place, groupKey: "other" })).toBe(false);
    expect(hasDraftIn(drafts, { ...place, scope: "site|2026-01-16" })).toBe(
      false,
    );
  });
});

describe("settleHeld", () => {
  const empty: TodayDay = {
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
  };
  const options = {
    scope: place.scope,
    saving: new Set<string>(),
    separator: ",",
  };
  const typed: HeldState = {
    drafts: holdDrafts({}, place, [
      {
        check: check("a", null),
        draft: {
          ...draft(""),
          values: { note: { type: "text", value: "typed" } },
        },
      },
    ]),
    lostKeys: [],
  };

  it("remembers where typed answers were lost until told otherwise", () => {
    const lost = settleHeld(typed, empty, options);

    expect(lost).toEqual({ drafts: {}, lostKeys: ["group"] });
    expect(settleHeld(lost, empty, options)).toBe(lost);
  });

  it("remembers every check that lost answers in one reload", () => {
    const drafts = holdDrafts(typed.drafts, { ...place, groupKey: "other" }, [
      { check: check("b", null), draft: typed.drafts.a ?? draft("") },
    ]);

    expect(settleHeld({ ...typed, drafts }, empty, options).lostKeys).toEqual([
      "group",
      "other",
    ]);
  });

  it("returns the same state when there is nothing to settle", () => {
    const saving = { ...options, saving: new Set(["a"]) };
    const elsewhere = { ...options, scope: "site|2026-01-16" };

    expect(settleHeld(typed, empty, saving)).toBe(typed);
    expect(settleHeld(typed, empty, elsewhere)).toBe(typed);
  });
});
