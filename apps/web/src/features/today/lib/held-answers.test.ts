import {
  evaluateAnswers,
  type FormDefinition,
  type TodayCheckItem,
} from "@haccp/shared";
import { describe, expect, it } from "vitest";
import { sanitizeMeasurementDraft } from "@/features/checks/lib/measurement";
import {
  entryView,
  savedRecord,
  type EntryDraft,
  type FormContext,
} from "./entry-draft";
import {
  dropUnsaved,
  hasDraftIn,
  holdDrafts,
  leaveHeld,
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

const nothing: HeldState = { drafts: {}, typingIn: null, lostKeys: [] };

describe("holdDrafts", () => {
  it("starts from the record on screen", () => {
    const { drafts } = holdDrafts(nothing, place, [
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
    const before = holdDrafts(nothing, place, [
      { check: check("a", FIRST), draft: draft("one") },
      { check: check("b", null), draft: draft("other") },
    ]);
    const after = holdDrafts(before, place, [
      { check: check("a", SECOND), draft: draft("two") },
    ]);

    expect(after.drafts.a).toMatchObject({
      note: "two",
      base: { recordedAt: FIRST },
    });
    expect(after.drafts.b).toBe(before.drafts.b);
  });

  it("keeps the starting record when a held draft is passed back changed", () => {
    const before = holdDrafts(nothing, place, [
      { check: check("a", null), draft: draft("one") },
    ]);
    const after = holdDrafts(before, place, [
      { check: check("a", FIRST), draft: { ...before.drafts.a, note: "two" } },
    ]);

    expect(after.drafts.a).toMatchObject({ note: "two", base: null });
  });

  it("remembers the check typed in last, and none after filling in several", () => {
    const change = (key: string) => ({
      check: check(key, null),
      draft: draft("typed"),
    });
    const first = holdDrafts(nothing, place, [change("a")]);
    const second = holdDrafts(first, place, [change("b")]);

    expect(first.typingIn).toBe("a");
    expect(second.typingIn).toBe("b");
    expect(
      holdDrafts(second, place, [change("c"), change("d")]).typingIn,
    ).toBeNull();
  });
});

describe("hasDraftIn", () => {
  it("counts only this check's drafts, on this day", () => {
    const { drafts } = holdDrafts(nothing, place, [
      { check: check("a", null), draft: draft("typed") },
    ]);

    expect(hasDraftIn(drafts, place)).toBe(true);
    expect(hasDraftIn(drafts, { ...place, groupKey: "other" })).toBe(false);
    expect(hasDraftIn(drafts, { ...place, scope: "site|2026-01-16" })).toBe(
      false,
    );
  });
});

describe("dropUnsaved", () => {
  it("keeps only what is being saved", () => {
    const typed = holdDrafts(nothing, place, [
      { check: check("a", null), draft: draft("sent") },
      { check: check("b", null), draft: draft("typed") },
    ]);

    const left = dropUnsaved(
      { ...typed, typingIn: "b", lostKeys: ["c"] },
      new Set(["a"]),
    );

    expect(left).toEqual({ ...nothing, drafts: { a: typed.drafts.a } });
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
  const typed = holdDrafts(nothing, place, [
    {
      check: check("a", null),
      draft: {
        ...draft(""),
        values: { note: { type: "text", value: "typed" } },
      },
    },
  ]);

  it("remembers where typed answers were lost until told otherwise", () => {
    const lost = settleHeld(typed, empty, options);

    expect(lost).toMatchObject({ drafts: {}, lostKeys: ["group"] });
    expect(settleHeld(lost, empty, options)).toBe(lost);
  });

  it("remembers every check that lost answers in one reload", () => {
    const both = holdDrafts(typed, { ...place, groupKey: "other" }, [
      { check: check("b", null), draft: typed.drafts.a },
    ]);

    expect(settleHeld(both, empty, options).lostKeys).toEqual([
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

describe("a colleague's record that arrives while I type", () => {
  const field = {
    id: "weight",
    type: "measurement",
    label: "Weight",
    required: true,
    parameter: "weight_kg",
    unit: "kilograms",
    limits: { min: 0, max: 10 },
  } as const;
  const definition: FormDefinition = {
    correctiveAction: "off",
    fields: [field],
  };
  const limits = { weight: field.limits };
  const form: FormContext = { definition, limits, separator: "," };
  const options = {
    scope: place.scope,
    saving: new Set<string>(),
    separator: ",",
  };

  function row(key: string, weight: number | null, at = FIRST): TodayCheck {
    const item = check(key, weight === null ? null : at);
    return {
      ...item,
      checkItem: {
        ...item.checkItem,
        resolvedLimits: limits,
        values:
          weight === null
            ? null
            : evaluateAnswers(definition, limits, { weight }).values,
      },
    };
  }

  const dayWith = (...checks: TodayCheck[]) =>
    ({
      todo: [{ checks, form: { definition } }],
      later: [],
      done: [],
      entries: [],
    }) as unknown as TodayDay;

  /** The next key goes on the text in the field, as it does in the form. */
  function press(state: HeldState, item: TodayCheck, key: string): HeldState {
    const { shown } = view(state, item);
    const before = shown.values.weight;
    if (before?.type !== "measurement") throw new Error("No reading shown");
    const digits = sanitizeMeasurementDraft(
      before.digits + key,
      ",",
      field.unit,
    );
    return holdDrafts(state, place, [
      {
        check: item,
        draft: {
          ...shown,
          values: { weight: { type: "measurement", sign: 1, digits } },
        },
      },
    ]);
  }

  const view = (state: HeldState, item: TodayCheck) =>
    entryView(form, state.drafts[item.key], savedRecord(item.checkItem), false);

  const open = row("a", null);
  const theirs = row("a", 3);

  it("asks once I type on past their answer", () => {
    const typing = press(nothing, open, "3");
    const arrived = settleHeld(typing, dayWith(theirs), options);
    const after = press(press(arrived, theirs, ","), theirs, "8");

    expect(after.drafts.a).toMatchObject({
      base: null,
      values: { weight: { digits: "3,8" } },
    });
    expect(view(after, theirs).clash).toEqual(savedRecord(theirs.checkItem));
  });

  it("leaves the text in the field alone", () => {
    const typing = [..."3,0"].reduce(
      (state, key) => press(state, open, key),
      nothing,
    );
    const arrived = settleHeld(typing, dayWith(theirs), options);

    expect(press(arrived, theirs, "5").drafts.a?.values).toEqual({
      weight: { type: "measurement", sign: 1, digits: "3,05" },
    });
  });

  it("shows theirs once I leave the field", () => {
    const typing = press(nothing, open, "3");
    const day = dayWith(theirs);
    const arrived = settleHeld(typing, day, options);

    expect(arrived).toBe(typing);
    expect(leaveHeld(arrived, day, options)).toEqual(nothing);
  });

  it("shows theirs if it comes after I left the field", () => {
    const left = leaveHeld(press(nothing, open, "3"), dayWith(open), options);

    expect(left.drafts.a).toBeDefined();
    expect(settleHeld(left, dayWith(theirs), options)).toEqual(nothing);
  });

  it("shows theirs at once in a check I am not typing in", () => {
    const other = row("b", null);
    const typing = press(press(nothing, open, "3"), other, "3");
    const arrived = settleHeld(typing, dayWith(theirs, row("b", 3)), options);

    expect(Object.keys(arrived.drafts)).toEqual(["b"]);
  });

  it("shows theirs at once when what I typed is back where it began", () => {
    const mine = row("a", 2);
    const corrected = row("a", 3, SECOND);
    const back = press(nothing, mine, ",");

    expect(back.drafts.a?.values).toMatchObject({ weight: { digits: "2," } });
    const same = press(back, mine, "0");
    expect(settleHeld(same, dayWith(corrected), options).drafts).toEqual({});
  });

  it("remembers that I left while the day is still loading", () => {
    expect(
      leaveHeld(press(nothing, open, "3"), null, options).typingIn,
    ).toBeNull();
    expect(leaveHeld(nothing, null, options)).toBe(nothing);
  });
});
