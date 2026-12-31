import {
  evaluateAnswers,
  type AnswersInput,
  type CheckboxField,
  type ChoiceField,
  type FormDefinition,
  type FormField,
  type MeasurementField,
  type TodayCheckItem,
} from "@haccp/shared";
import { describe, expect, it } from "vitest";
import {
  entryView,
  savedRecord,
  type FormContext,
  type HeldDraft,
  type HeldDrafts,
} from "./entry-draft";
import { settleHeld } from "./held-answers";
import {
  inlineField,
  inlineOptions,
  inlineRows,
  isListDone,
  passingDraft,
  resettableKeys,
  TICK_OPTION_ID,
  toggleOption,
  withAction,
  withValue,
  type InlineRow,
} from "./inline-check";
import type { FieldDraft } from "@/features/checks/lib/answer-draft";
import type { TodayCheck, TodayDay, TodayGroup } from "./today-day";

const tick: CheckboxField = {
  id: "cleaned",
  label: "Cleaned",
  required: true,
  type: "checkbox",
};

const result: ChoiceField = {
  id: "result",
  label: "Result",
  required: true,
  type: "choice",
  multiple: false,
  options: [
    { id: "clean", label: "Clean", fails: false },
    { id: "dirty", label: "Not clean", fails: true },
  ],
};

const temperature: MeasurementField = {
  id: "temp",
  label: "Temperature",
  required: true,
  type: "measurement",
  parameter: "temperature",
  unit: "celsius",
  limits: { min: 0, max: 4 },
};

function definition(fields: FormField[]): FormDefinition {
  return { fields, correctiveAction: "required_on_fail" };
}

const EARLIER = "2026-01-15T06:05:00.000Z";
const LATER = "2026-01-15T07:10:00.000Z";
const LATEST = "2026-01-15T07:20:00.000Z";

function check(
  key: string,
  form: FormDefinition,
  answers: AnswersInput | null = null,
  completedAt = EARLIER,
): TodayCheck {
  const resolvedLimits = Object.fromEntries(
    form.fields.flatMap((field) =>
      field.type === "measurement" ? [[field.id, field.limits]] : [],
    ),
  );
  const values = answers
    ? evaluateAnswers(form, resolvedLimits, answers).values
    : null;
  return {
    key,
    checkItem: {
      resolvedLimits,
      values,
      corrective: null,
      recordState: answers ? "active" : "none",
      completedAt: answers ? completedAt : null,
    } as unknown as TodayCheckItem,
    status: answers ? "completed" : "pending",
    isDone: answers !== null,
    isDeviation: false,
  };
}

const reading = (sign: 1 | -1, digits: string) =>
  ({ type: "measurement", sign, digits }) as const;

/** A row typed into, on top of what the check had when typing began. */
function held(
  onTopOf: TodayCheck,
  value: FieldDraft,
  overrides: Partial<HeldDraft> = {},
): HeldDraft {
  return {
    values: { temp: value },
    answerIds: [],
    note: "",
    scope: "site|2026-01-15",
    groupKey: "group",
    base: savedRecord(onTopOf.checkItem),
    ...overrides,
  };
}

describe("inlineField", () => {
  it("answers any form with one control on the rows", () => {
    expect(inlineField(definition([tick]))).toBe(tick);
    expect(inlineField(definition([temperature]))).toBe(temperature);
    expect(
      inlineField(definition([{ ...tick, required: false }])),
    ).not.toBeNull();
  });

  it("opens forms with more than one control", () => {
    expect(inlineField(definition([temperature, tick]))).toBeNull();
  });
});

describe("inlineOptions", () => {
  const many: ChoiceField = {
    ...result,
    options: ["a", "b", "c", "d"].map((id) => ({
      id,
      label: id,
      fails: false,
    })),
  };

  it("gives a tick one button named after the field", () => {
    expect(inlineOptions(tick)).toEqual([
      { id: TICK_OPTION_ID, label: "Cleaned", fails: false },
    ]);
  });

  it("uses buttons for short choices and a select past three options", () => {
    expect(inlineOptions(result)).toBe(result.options);
    expect(inlineOptions(many)).toBeNull();
    expect(inlineOptions({ ...many, multiple: true })).toBe(many.options);
  });

  it("leaves readings, text and dates to an input", () => {
    expect(inlineOptions(temperature)).toBeNull();
  });
});

describe("passingDraft", () => {
  it("fills ticks and the first passing option", () => {
    expect(passingDraft(tick)).toEqual({ type: "checkbox", value: true });
    expect(passingDraft(result)).toEqual({ type: "choice", value: ["clean"] });
  });

  it("has nothing to fill for readings or when every option fails", () => {
    expect(passingDraft(temperature)).toBeNull();
    expect(
      passingDraft({
        ...result,
        options: [{ id: "x", label: "X", fails: true }],
      }),
    ).toBeNull();
  });
});

describe("toggleOption", () => {
  it("takes a single choice back on a second tap", () => {
    const chosen = toggleOption(result, { type: "choice", value: [] }, "clean");
    expect(chosen).toEqual({ type: "choice", value: ["clean"] });
    expect(toggleOption(result, chosen, "clean")).toEqual({
      type: "choice",
      value: [],
    });
    expect(toggleOption(result, chosen, "dirty")).toEqual({
      type: "choice",
      value: ["dirty"],
    });
  });

  it("adds to a multiple choice", () => {
    const multiple = { ...result, multiple: true };
    expect(
      toggleOption(multiple, { type: "choice", value: ["clean"] }, "dirty"),
    ).toEqual({ type: "choice", value: ["clean", "dirty"] });
  });
});

describe("inlineRows", () => {
  const form = definition([temperature]);

  function rows(
    checks: TodayCheck[],
    drafts: HeldDrafts = {},
    saving: ReadonlySet<string> = new Set(),
  ) {
    return inlineRows(form, temperature, checks, drafts, ",", saving);
  }

  it("judges a typed reading against the item's limits", () => {
    const checks = [check("a", form), check("b", form)] as const;
    const [a, b] = rows([...checks], {
      a: held(checks[0], reading(1, "3,5")),
      b: held(checks[1], reading(1, "7")),
    });

    expect(a).toMatchObject({ isReady: true, fails: false, issue: null });
    expect(b).toMatchObject({ isReady: true, fails: true });
  });

  it("holds back a reading still being typed", () => {
    const open = check("a", form);
    const [row] = rows([open], { a: held(open, reading(1, "4,")) });

    expect(row).toMatchObject({ isReady: false, issue: "invalid" });
  });

  it("reads a minus typed into the text as a negative reading", () => {
    const open = check("a", form);
    const [row] = rows([open], { a: held(open, reading(1, "-2")) });

    expect(row).toMatchObject({ isReady: true, fails: true });
  });

  it("shows what is saved and only counts a real change", () => {
    const saved = check("a", form, { temp: 3 });
    const [unchanged] = rows([saved]);
    const [same] = rows([saved], { a: held(saved, reading(1, "3,0")) });

    expect(unchanged).toMatchObject({
      value: reading(1, "3"),
      hasDraft: false,
      isReady: false,
    });
    expect(same).toMatchObject({
      value: reading(1, "3,0"),
      hasDraft: false,
      isReady: false,
    });
  });

  it("shows a colleague's reading on a row I haven't touched", () => {
    const mine = check("a", form);
    const [, before] = rows([mine, check("b", form)], {
      a: held(mine, reading(1, "2")),
    });
    const [, after] = rows([mine, check("b", form, { temp: 3 })], {
      a: held(mine, reading(1, "2")),
    });

    expect(before).toMatchObject({ value: reading(1, ""), isEmpty: true });
    expect(after).toMatchObject({
      value: reading(1, "3"),
      isEmpty: false,
      hasDraft: false,
      isReady: false,
    });
  });

  it("keeps my typed row when another row gets a record", () => {
    const mine = check("a", form);
    const [row] = rows([mine, check("b", form, { temp: 3 })], {
      a: held(mine, reading(1, "2")),
    });

    expect(row).toMatchObject({
      value: reading(1, "2"),
      hasDraft: true,
      isReady: true,
    });
  });

  it("has nothing to save once my reading equals the colleague's", () => {
    const theirs = check("a", form, { temp: 3 }, LATER);
    const [row] = rows([theirs], {
      a: held(check("a", form), reading(1, "3")),
    });

    expect(row).toMatchObject({ hasDraft: false, isReady: false });
  });

  it("holds back one clashing row of twelve and leaves the other eleven ready", () => {
    const keys = Array.from({ length: 12 }, (_, index) => `item-${index}`);
    const open = keys.map((key) => check(key, form));
    const drafts = Object.fromEntries(
      open.map((item) => [item.key, held(item, reading(1, "2"))]),
    );
    const theirs = check("item-4", form, { temp: 3.5 }, LATER);
    const result = rows(
      open.map((item) => (item.key === theirs.key ? theirs : item)),
      drafts,
    );

    expect(
      result.filter((row) => row.clash !== null).map((row) => row.check.key),
    ).toEqual(["item-4"]);
    expect(result[4]).toMatchObject({
      value: reading(1, "2"),
      hasDraft: true,
      isReady: false,
      clash: savedRecord(theirs.checkItem),
      differing: ["temp"],
    });
    expect(result.filter((row) => row.isReady)).toHaveLength(11);
  });

  it("follows their newest record, and stops asking when it equals mine", () => {
    const mine = { a: held(check("a", form), reading(1, "2")) };
    const [first] = rows([check("a", form, { temp: 3.5 }, LATER)], mine);
    const [newest] = rows([check("a", form, { temp: 3 }, LATEST)], mine);
    const [equal] = rows([check("a", form, { temp: 2 }, LATEST)], mine);

    expect(first?.clash).toMatchObject({
      recordedAt: LATER,
      values: { temp: { value: 3.5 } },
    });
    expect(newest?.clash).toMatchObject({
      recordedAt: LATEST,
      values: { temp: { value: 3 } },
    });
    expect(equal).toMatchObject({
      clash: null,
      differing: [],
      isReady: false,
      hasDraft: false,
    });
  });

  it("stops asking when their record is undone", () => {
    const mine = { a: held(check("a", form), reading(1, "2")) };
    const [asking] = rows([check("a", form, { temp: 3.5 }, LATER)], mine);
    const [undone] = rows([check("a", form)], mine);

    expect(asking?.isReady).toBe(false);
    expect(undone).toMatchObject({
      clash: null,
      value: reading(1, "2"),
      isReady: true,
    });
  });

  it("keeps the chosen action on a clashing row, and doesn't call it ready", () => {
    const [row] = rows([check("a", form, { temp: 3.5 }, LATER)], {
      a: held(check("a", form), reading(1, "7"), { note: "Door open" }),
    });

    expect(row).toMatchObject({
      fails: true,
      hasDraft: true,
      isReady: false,
      note: "Door open",
    });
  });

  it("keeps a row as typed while it is being saved", () => {
    // Already marked as recorded, before the API has answered.
    const marked = check("a", form, { temp: 7 }, LATER);
    const [row, other] = rows(
      [marked, check("b", form)],
      { a: held(check("a", form), reading(1, "7"), { note: "Door open" }) },
      new Set(["a"]),
    );

    expect(row).toMatchObject({
      isSaving: true,
      isReady: true,
      note: "Door open",
    });
    expect(other?.isSaving).toBe(false);
  });
});

describe("a failing row with a saved action", () => {
  const form = definition([temperature]);
  const saved = failing("a", 7, EARLIER);
  const context: FormContext = {
    definition: form,
    limits: { temp: temperature.limits },
    separator: ",",
  };

  function failing(key: string, temp: number, at: string): TodayCheck {
    const row = check(key, form, { temp }, at);
    row.checkItem.corrective = {
      answers: [{ id: "a_moved", label: "Moved stock" }],
      note: null,
    };
    return row;
  }

  /** Types each text in turn, as the page would hold it. */
  function type(...texts: string[]): HeldDraft {
    let typed: HeldDraft | undefined;
    for (const text of texts) {
      const next = withValue(
        context,
        temperature,
        saved,
        typed,
        reading(1, text),
      );
      typed = next ? held(saved, reading(1, text), next) : undefined;
    }
    if (!typed) throw new Error("Nothing is held");
    return typed;
  }

  function row(onScreen: TodayCheck, draft: HeldDraft) {
    return inlineRows(
      form,
      temperature,
      [onScreen],
      { a: draft },
      ",",
      new Set(),
    )[0];
  }

  it("has nothing to save when the same reading is written another way", () => {
    expect(row(saved, type("7,0"))).toMatchObject({
      value: reading(1, "7,0"),
      hasDraft: false,
      isReady: false,
      fails: true,
    });
  });

  it("gives way to a colleague's correction once written that way", () => {
    const corrected = check("a", form, { temp: 3 }, LATER);
    const draft = type("7,", "7,0");
    const group = {
      key: "group",
      form: { definition: form },
      checks: [corrected],
    } as unknown as TodayGroup;
    const day = { todo: [], later: [], done: [group], entries: [] };

    expect(
      entryView(context, draft, savedRecord(corrected.checkItem), false).clash,
    ).toBeNull();
    expect(
      settleHeld(
        { drafts: { a: draft }, typingIn: null, lostKeys: [] },
        day as unknown as TodayDay,
        { scope: draft.scope, saving: new Set(), separator: "," },
      ),
    ).toEqual({ drafts: {}, typingIn: null, lostKeys: [] });
  });

  it("starts another failing reading without the saved action", () => {
    expect(type("8")).toMatchObject({ answerIds: [], note: "" });
    expect(type("7,", "7,0", "7,05")).toMatchObject({
      answerIds: [],
      note: "",
    });
    expect(row(saved, type("7,0", "8"))?.isReady).toBe(true);
  });

  it("counts another action on the same reading, until it is taken back", () => {
    const chosen = withAction(context, type("8"), { answerIds: ["a_called"] });
    const back = withValue(
      context,
      temperature,
      saved,
      held(saved, reading(1, "8"), chosen),
      reading(1, "7,0"),
    );
    const same = held(saved, reading(1, "7,0"), back ?? {});

    expect(row(saved, same)).toMatchObject({
      hasDraft: true,
      answerIds: ["a_called"],
    });
    expect(
      row(saved, { ...same, ...withAction(context, same, { answerIds: [] }) }),
    ).toMatchObject({ hasDraft: false, isReady: false });
  });
});

describe("isListDone", () => {
  const rows = (typed: Record<string, boolean>) =>
    Object.entries(typed).map(
      ([key, hasDraft]) => ({ check: { key }, hasDraft }) as InlineRow,
    );

  it("waits for a row typed into while the others were being saved", () => {
    expect(isListDone(rows({ a: true, b: true, c: false }), ["a"], ["a"])).toBe(
      false,
    );
  });

  it("waits for a row that still clashes", () => {
    const form = definition([temperature]);
    const clashing = inlineRows(
      form,
      temperature,
      [
        check("a", form, { temp: 2 }, LATER),
        check("b", form, { temp: 3.5 }, LATER),
      ],
      { b: held(check("b", form), reading(1, "2")) },
      ",",
      new Set(),
    );

    expect(isListDone(clashing, ["a"], ["a"])).toBe(false);
  });

  it("is done once everything sent was saved and nothing else is typed", () => {
    const sent = ["a", "b"];

    expect(isListDone(rows({ a: true, b: true, c: false }), sent, sent)).toBe(
      true,
    );
    expect(isListDone(rows({ a: true, b: true }), sent, ["a"])).toBe(false);
  });
});

describe("resettableKeys", () => {
  it("leaves out clashing rows, which have their own way back", () => {
    const form = definition([temperature]);
    const open = [check("a", form), check("b", form), check("c", form)];
    const result = inlineRows(
      form,
      temperature,
      open.map((item) =>
        item.key === "b" ? check("b", form, { temp: 3.5 }, LATER) : item,
      ),
      {
        a: held(check("a", form), reading(1, "2")),
        b: held(check("b", form), reading(1, "2")),
      },
      ",",
      new Set(),
    );

    expect(resettableKeys(result)).toEqual(["a", "c"]);
  });
});

describe("withValue", () => {
  const form = definition([temperature]);
  const context: FormContext = {
    definition: form,
    limits: { temp: temperature.limits },
    separator: ",",
  };
  const saved = check("a", form, { temp: 3 });

  it("drops a draft that matches what is saved", () => {
    expect(
      withValue(
        context,
        temperature,
        saved,
        held(saved, reading(1, "4")),
        reading(1, "3"),
      ),
    ).toBeNull();
  });

  it("keeps the text while typing passes through the saved answer", () => {
    expect(
      withValue(
        context,
        temperature,
        saved,
        held(saved, reading(1, "3,")),
        reading(1, "3,0"),
      )?.values,
    ).toEqual({ temp: reading(1, "3,0") });
  });

  it("compares with the answer typing began from, not a colleague's", () => {
    const open = check("a", form);
    const theirs = check("a", form, { temp: 3 }, LATER);
    const typed = held(open, reading(1, "4"));

    expect(
      withValue(context, temperature, theirs, typed, reading(1, "3"))?.values,
    ).toEqual({ temp: reading(1, "3") });
    // Emptied, it would otherwise fill with their reading under the cursor.
    expect(
      withValue(context, temperature, theirs, typed, reading(1, ""))?.values,
    ).toEqual({ temp: reading(1, "") });
  });

  it("keeps an emptied reading so it can be retyped", () => {
    expect(
      withValue(context, temperature, saved, undefined, reading(1, "")),
    ).toEqual({ values: { temp: reading(1, "") }, answerIds: [], note: "" });
  });

  it("lets an emptied tap fall back to what is saved", () => {
    const taps = definition([result]);
    expect(
      withValue(
        { definition: taps, limits: {}, separator: "," },
        result,
        check("a", taps, { result: "clean" }),
        undefined,
        { type: "choice", value: [] },
      ),
    ).toBeNull();
  });

  it("drops a tap that chooses what is saved again, in any order", () => {
    const several: ChoiceField = { ...result, multiple: true };
    const taps = definition([several]);
    const both = check("a", taps, { result: ["clean", "dirty"] });
    const tap = (...value: string[]) =>
      withValue(
        { definition: taps, limits: {}, separator: "," },
        several,
        both,
        undefined,
        { type: "choice", value },
      );

    expect(tap("clean", "dirty")).toBeNull();
    expect(tap("clean")?.values).toEqual({
      result: { type: "choice", value: ["clean"] },
    });
  });

  it("tells a minus or a trailing comma apart from an empty field", () => {
    const open = check("a", form);

    for (const digits of ["-", "4,"]) {
      expect(
        withValue(context, temperature, open, undefined, reading(1, digits))
          ?.values,
      ).toEqual({ temp: reading(1, digits) });
    }
    expect(
      withValue(context, temperature, open, undefined, reading(1, "")),
    ).toBeNull();
  });

  it("keeps the chosen actions while the value changes", () => {
    expect(
      withValue(
        context,
        temperature,
        saved,
        held(saved, reading(1, "7"), {
          answerIds: ["a_moved"],
          note: "Door open",
        }),
        reading(1, "8"),
      ),
    ).toMatchObject({ answerIds: ["a_moved"], note: "Door open" });
  });
});
