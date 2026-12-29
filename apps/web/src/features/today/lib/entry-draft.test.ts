import {
  evaluateAnswers,
  type AnswersInput,
  type CheckVersionSummary,
  type FormDefinition,
  type TodayCheckItem,
  type TodayResponse,
} from "@haccp/shared";
import { describe, expect, it } from "vitest";
import { sanitizeMeasurementDraft } from "@/features/checks/lib/measurement";
import {
  differingFields,
  draftFromRecord,
  draftState,
  entryView,
  isTyped,
  isUneditedTheirs,
  savedRecord,
  settleDrafts,
  type EntryDraft,
  type FormContext,
  type HeldDraft,
  type HeldDrafts,
  type SavedRecord,
} from "./entry-draft";
import { buildTodayDay } from "./today-day";

const reading = {
  id: "temp",
  type: "measurement",
  label: "Temperature",
  required: true,
  parameter: "temperature",
  unit: "celsius",
  limits: { min: 0, max: 4 },
} as const;

const corrective: FormDefinition["corrective"] = {
  answers: [
    { id: "a_moved", label: "Moved stock" },
    { id: "a_called", label: "Called service" },
  ],
  multiple: true,
  allowNote: true,
};

const ONE_READING: FormDefinition = {
  correctiveAction: "required_on_fail",
  corrective,
  fields: [reading],
};

const LONGER: FormDefinition = {
  correctiveAction: "required_on_fail",
  corrective,
  fields: [
    reading,
    {
      id: "issues",
      type: "choice",
      label: "Issues",
      required: false,
      multiple: true,
      options: [
        { id: "frost", label: "Frost", fails: false },
        { id: "smell", label: "Smell", fails: false },
      ],
    },
    {
      id: "comment",
      type: "text",
      label: "Comment",
      required: false,
      multiline: false,
    },
  ],
};

const limits = { temp: reading.limits };

const one: FormContext = { definition: ONE_READING, limits, separator: "," };
const longer: FormContext = { definition: LONGER, limits, separator: "," };

const EARLIER = "2026-01-15T06:05:00.000Z";
const LATER = "2026-01-15T07:10:00.000Z";

function record(
  form: FormContext,
  answers: AnswersInput,
  overrides: Partial<SavedRecord> = {},
): SavedRecord {
  return {
    recordedAt: LATER,
    values: evaluateAnswers(form.definition, form.limits, answers).values,
    corrective: null,
    ...overrides,
  };
}

/** What the page holds once somebody has changed `changes` on top of `base`. */
function held(
  form: FormContext,
  base: SavedRecord | null,
  changes: AnswersInput = {},
  overrides: Partial<HeldDraft> = {},
): HeldDraft {
  const start = draftFromRecord(form, base);
  const typed = draftFromRecord(form, record(form, changes));
  const values = { ...start.values };
  for (const id of Object.keys(changes)) values[id] = typed.values[id]!;

  return {
    ...start,
    values,
    scope: "site|2026-01-15",
    groupKey: "group",
    base,
    ...overrides,
  };
}

/** A reading as it sits in the input, which may not be a number yet. */
function typing(digits: string, base: SavedRecord | null = null): HeldDraft {
  return held(
    one,
    base,
    {},
    { values: { temp: { type: "measurement", sign: 1, digits } } },
  );
}

describe("savedRecord", () => {
  it("is the record only while it is active", () => {
    const active = checkItem("a", { temp: 9 }, ["a_moved"]);

    expect(savedRecord(active)).toEqual({
      recordedAt: LATER,
      values: active.values,
      corrective: { answerIds: ["a_moved"], note: "" },
    });
    expect(savedRecord(checkItem("a"))).toBeNull();
    expect(savedRecord({ ...active, recordState: "voided" })).toBeNull();
  });
});

describe("draftState", () => {
  it("is mine while the record is the one I started from", () => {
    const base = record(one, { temp: 2 }, { recordedAt: EARLIER });

    expect(draftState(one, typing("3"), null)).toBe("mine");
    expect(draftState(one, typing("3", base), { ...base })).toBe("mine");
    expect(draftState(one, held(one, base), { ...base })).toBe("mine");
  });

  it("shows theirs when I typed nothing, or typed something and changed it back", () => {
    const base = record(one, { temp: 2 }, { recordedAt: EARLIER });
    const theirs = record(one, { temp: 3.5 });

    expect(draftState(one, held(one, null), theirs)).toBe("superseded");
    expect(draftState(one, typing(""), theirs)).toBe("superseded");
    expect(draftState(one, typing("2", base), theirs)).toBe("superseded");
    expect(draftState(one, held(one, base), null)).toBe("superseded");
  });

  it("shows theirs when it has the same answer", () => {
    const theirs = record(one, { temp: 3.5 });

    expect(draftState(one, typing("3,5"), theirs)).toBe("superseded");
    expect(draftState(one, typing("3.50"), theirs)).toBe("superseded");
  });

  it("asks when the answer differs", () => {
    const theirs = record(one, { temp: 3.5 });
    const unread = record(one, {});

    expect(draftState(one, typing("4,1"), theirs)).toBe("clash");
    // "-" and "4," send the same null as an empty field, but are not one.
    expect(draftState(one, typing("-"), unread)).toBe("clash");
    expect(draftState(one, typing("4,"), unread)).toBe("clash");
  });

  it("asks in a longer form when they filled in what I haven't", () => {
    const theirs = record(longer, {
      temp: 3.5,
      issues: ["frost"],
      comment: "Door closed",
    });

    expect(draftState(longer, held(longer, null, { temp: 3.5 }), theirs)).toBe(
      "clash",
    );
  });

  it("shows theirs for the same failed reading when I have no action", () => {
    const theirs = record(
      one,
      { temp: 9 },
      { corrective: { answerIds: ["a_moved"], note: "" } },
    );

    expect(draftState(one, typing("9"), theirs)).toBe("superseded");
  });

  it("asks for the same failed reading with another action", () => {
    const theirs = record(
      one,
      { temp: 9 },
      { corrective: { answerIds: ["a_moved"], note: "" } },
    );
    const mine = typing("9");

    expect(draftState(one, { ...mine, answerIds: ["a_called"] }, theirs)).toBe(
      "clash",
    );
    expect(
      draftState(
        one,
        { ...mine, answerIds: ["a_moved"], note: "Door open" },
        theirs,
      ),
    ).toBe("clash");
    expect(
      draftState(one, { ...mine, answerIds: ["a_moved"], note: " " }, theirs),
    ).toBe("superseded");
  });

  it("counts a saved action taken back in a longer form as typed", () => {
    const base = record(
      longer,
      { temp: 9 },
      { corrective: { answerIds: ["a_moved"], note: "" } },
    );

    expect(isTyped(longer, held(longer, base))).toBe(false);
    expect(isTyped(longer, held(longer, base, {}, { answerIds: [] }))).toBe(
      true,
    );
  });

  it("ignores an action left over from a reading that no longer fails", () => {
    const base = record(one, { temp: 2 }, { recordedAt: EARLIER });
    const theirs = record(one, { temp: 3.5 });
    const leftover = { answerIds: ["a_called"], note: "Door open" };

    expect(draftState(one, { ...typing("3,5"), ...leftover }, theirs)).toBe(
      "superseded",
    );
    expect(draftState(one, { ...typing("2", base), ...leftover }, theirs)).toBe(
      "superseded",
    );
  });

  it("stays mine when their record is undone", () => {
    const base = record(one, { temp: 3.5 }, { recordedAt: EARLIER });
    const failed = record(
      one,
      { temp: 9 },
      {
        recordedAt: EARLIER,
        corrective: { answerIds: ["a_moved"], note: "" },
      },
    );

    expect(draftState(one, typing("4,1", base), null)).toBe("mine");
    // Only the action changed, or was cleared: still something I did.
    expect(
      draftState(one, held(one, failed, {}, { answerIds: ["a_called"] }), null),
    ).toBe("mine");
    expect(
      draftState(one, held(one, failed, {}, { answerIds: [] }), null),
    ).toBe("mine");
  });

  it("ignores a space at the end and the order of ticked options", () => {
    const answers = {
      temp: 9,
      issues: ["frost", "smell"],
      comment: "Door closed",
    };
    const action = { answerIds: ["a_moved", "a_called"], note: "Door open" };
    const theirs = record(longer, answers, { corrective: action });
    const base = record(longer, answers, {
      recordedAt: EARLIER,
      corrective: action,
    });
    const retyped = {
      issues: ["smell", "frost"],
      comment: "Door closed ",
    };
    const reordered = {
      answerIds: ["a_called", "a_moved"],
      note: "Door open ",
    };

    expect(
      draftState(
        longer,
        held(longer, null, { ...answers, ...retyped }, reordered),
        theirs,
      ),
    ).toBe("superseded");
    expect(
      draftState(longer, held(longer, base, retyped, reordered), null),
    ).toBe("superseded");
  });

  it("asks again when a reading only passed through theirs", () => {
    const theirs = record(one, { temp: 3.5 });

    expect(draftState(one, typing("3,5"), theirs)).toBe("superseded");
    expect(draftState(one, typing("3,55"), theirs)).toBe("clash");
  });
});

describe("differingFields", () => {
  it("names only the questions we answered differently, in the form's order", () => {
    const theirs = record(longer, {
      temp: 3.5,
      issues: ["frost", "smell"],
      comment: "Door closed",
    });
    const { values } = held(longer, null, {
      temp: 4,
      issues: ["smell", "frost"],
      comment: "Door open",
    });
    const mine: EntryDraft = {
      values: {
        comment: values.comment,
        issues: values.issues,
        temp: values.temp,
      },
      answerIds: [],
      note: "",
    };

    expect(differingFields(longer, mine, theirs)).toEqual(["temp", "comment"]);
  });
});

const EVERY_TYPE: FormContext = {
  definition: {
    correctiveAction: "required_on_fail",
    fields: [
      reading,
      { id: "cleaned", type: "checkbox", label: "Cleaned", required: false },
      {
        id: "result",
        type: "choice",
        label: "Result",
        required: false,
        multiple: false,
        options: [
          { id: "ok", label: "OK", fails: false },
          { id: "bad", label: "Bad", fails: true },
        ],
      },
      {
        id: "issues",
        type: "choice",
        label: "Issues",
        required: false,
        multiple: true,
        options: [
          { id: "frost", label: "Frost", fails: false },
          { id: "smell", label: "Smell", fails: false },
        ],
      },
      {
        id: "comment",
        type: "text",
        label: "Comment",
        required: false,
        multiline: false,
      },
      { id: "use_by", type: "date", label: "Use-by", required: false },
    ],
  },
  limits,
  separator: ",",
};

describe("saved answers", () => {
  it.each<[string, AnswersInput]>([
    ["nothing entered", {}],
    [
      "everything entered",
      {
        temp: 3.5,
        cleaned: true,
        result: "bad",
        issues: ["smell", "frost"],
        comment: "Door closed",
        use_by: "2026-02-01",
      },
    ],
    ["a zero reading and an unticked box", { temp: 0, cleaned: false }],
    ["a negative reading", { temp: -18.5 }],
  ])("never differ from their own draft: %s", (_name, answers) => {
    const saved = record(EVERY_TYPE, answers);
    const draft = draftFromRecord(EVERY_TYPE, saved);

    expect(differingFields(EVERY_TYPE, draft, saved)).toEqual([]);
  });

  it("count an unticked box and an empty date as nothing entered", () => {
    const saved = record(EVERY_TYPE, { cleaned: false, use_by: null });
    const { values } = draftFromRecord(EVERY_TYPE, null);

    expect(values.cleaned).toEqual({ type: "checkbox", value: false });
    expect(values.use_by).toEqual({ type: "date", value: "" });
    expect(
      differingFields(EVERY_TYPE, { values, answerIds: [], note: "" }, saved),
    ).toEqual([]);
    expect(
      differingFields(
        EVERY_TYPE,
        held(EVERY_TYPE, null, { cleaned: true, use_by: "2026-02-01" }),
        saved,
      ),
    ).toEqual(["cleaned", "use_by"]);
  });
});

const SCOPE = "site|2026-01-15";
const OTHER_VERSION = "v2";

function version(id: string): CheckVersionSummary {
  return {
    id,
    checkId: "check",
    checkName: "Fridge temperatures",
    category: "temperature",
    appliesTo: "per_item",
    onDemand: false,
    version: 1,
    publishedAt: "2026-01-01T00:00:00.000Z",
    definition: ONE_READING,
  };
}

/** Unrecorded unless `answers` are given. */
function checkItem(
  key: string,
  answers: AnswersInput | null = null,
  answerIds: string[] = [],
  overrides: Partial<TodayCheckItem> = {},
): TodayCheckItem {
  return {
    kind: "scheduled",
    occurrenceId: key,
    recordId: answers ? `record-${key}` : null,
    checkScheduleId: "schedule",
    title: "Fridge temperatures",
    checkVersionId: "v1",
    targetId: null,
    targetName: null,
    targetKind: null,
    area: null,
    resolvedLimits: limits,
    scheduledTime: "08:00",
    timeSlot: "morning",
    date: "2026-01-15",
    availableAt: "2026-01-14T22:00:00.000Z",
    dueAt: null,
    recordState: answers ? "active" : "none",
    status: answers ? "completed" : "pending",
    completedAt: answers ? LATER : null,
    completedBy: null,
    result: answers ? "pass" : null,
    values: answers
      ? evaluateAnswers(ONE_READING, limits, answers).values
      : null,
    corrective:
      answerIds.length > 0
        ? {
            answers: answerIds.map((id) => ({ id, label: id })),
            note: null,
          }
        : null,
    ...overrides,
  };
}

function today(checkItems: TodayCheckItem[], entries: TodayCheckItem[] = []) {
  const response: TodayResponse = {
    date: "2026-01-15",
    locationId: "site",
    currentUserId: "me",
    checkVersions: {
      v1: version("v1"),
      [OTHER_VERSION]: version(OTHER_VERSION),
    },
    sections: { morning: checkItems, afternoon: [], evening: [] },
    onDemand: { checks: [], items: [], entries },
  };
  // 09:00 in Sofia.
  return buildTodayDay(
    response,
    Temporal.Instant.from("2026-01-15T07:00:00Z"),
    "Europe/Sofia",
  );
}

const GROUP = "schedule|08:00|v1";

function settle(
  drafts: HeldDrafts,
  day: ReturnType<typeof today>,
  saving: string[] = [],
) {
  return settleDrafts(drafts, day, {
    scope: SCOPE,
    saving: new Set(saving),
    typingIn: null,
    separator: ",",
  });
}

describe("settleDrafts", () => {
  it("drops an accepted record's draft, so a later correction asks nothing", () => {
    const first = settle(
      { a: typing("3,5") },
      today([checkItem("a", { temp: 3.5 })]),
    );

    expect(first).toEqual({ drafts: {}, lostIn: [] });
    expect(
      settle(
        first.drafts,
        today([
          checkItem("a", { temp: 3.7 }, [], {
            completedAt: "2026-01-15T07:30:00.000Z",
          }),
        ]),
      ),
    ).toEqual({ drafts: {}, lostIn: [] });
  });

  it("keeps drafts of other days and locations", () => {
    const drafts: HeldDrafts = {
      yesterday: { ...typing("9"), scope: "site|2026-01-14" },
      elsewhere: { ...typing("9"), scope: "other|2026-01-15" },
    };

    const settled = settle(drafts, today([checkItem("a")]));

    expect(settled.drafts).toBe(drafts);
    expect(settled.lostIn).toEqual([]);
  });

  it("keeps a draft being saved, even when its record has appeared", () => {
    const drafts: HeldDrafts = { a: typing("3,5"), gone: typing("3,5") };

    const settled = settle(drafts, today([checkItem("a", { temp: 3.5 })]), [
      "a",
      "gone",
    ]);

    expect(settled.drafts).toBe(drafts);
    expect(settled.lostIn).toEqual([]);
  });

  it("keeps a clashing draft", () => {
    const drafts: HeldDrafts = { a: typing("4,1") };

    const settled = settle(drafts, today([checkItem("a", { temp: 3.5 })]));

    expect(settled.drafts).toBe(drafts);
  });

  it("names the check when a new version took the item being typed in", () => {
    const day = today([
      checkItem("a", { temp: 2 }),
      checkItem("b", { temp: 2 }),
      checkItem("c2", null, [], { checkVersionId: OTHER_VERSION }),
    ]);
    const own = { groupKey: GROUP };

    expect(settle({ c: { ...typing("3"), ...own } }, day)).toEqual({
      drafts: {},
      lostIn: [GROUP],
    });
    // Named once however many were lost, and an action alone counts as typing.
    const failed = record(
      one,
      { temp: 9 },
      { corrective: { answerIds: ["a_moved"], note: "" } },
    );
    expect(
      settle(
        {
          c: held(one, failed, {}, { ...own, answerIds: ["a_called"] }),
          d: { ...typing("-"), ...own },
        },
        day,
      ),
    ).toEqual({ drafts: {}, lostIn: [GROUP] });
  });

  it("says nothing about a lost draft that wasn't typed", () => {
    const base = record(longer, {
      temp: 3.5,
      issues: ["frost", "smell"],
      comment: "Door closed",
    });
    const drafts: HeldDrafts = {
      empty: typing(""),
      unchanged: held(longer, base, {
        issues: ["smell", "frost"],
        comment: "Door closed ",
      }),
      leftover: held(one, null, {}, { answerIds: ["a_moved"] }),
    };

    expect(settle(drafts, today([checkItem("a")]))).toEqual({
      drafts: {},
      lostIn: [],
    });
  });

  it("returns the same object when nothing changes", () => {
    const drafts: HeldDrafts = {
      todo: typing("3"),
      later: typing("3"),
      done: held(one, record(one, { temp: 2 }), { temp: 3 }),
      entry: held(one, record(one, { temp: 2 }), { temp: 3 }),
    };

    const settled = settle(
      drafts,
      today(
        [
          checkItem("todo"),
          checkItem("later", null, [], { scheduledTime: "16:00" }),
          checkItem("done", { temp: 2 }, [], { scheduledTime: "07:00" }),
        ],
        [
          checkItem("entry", { temp: 2 }, [], {
            kind: "on_demand",
            occurrenceId: null,
            recordId: "entry",
          }),
        ],
      ),
    );

    expect(settled.drafts).toBe(drafts);
    expect(settled.lostIn).toEqual([]);
  });
});

describe("entryView", () => {
  const theirs = record(one, { temp: 3.5 });

  it("shows my answers and the clash", () => {
    const mine = typing("4,1");
    const view = entryView(one, mine, theirs, false);

    expect(view).toMatchObject({ isTyped: true, clash: theirs });
    expect(view.shown.values).toEqual(mine.values);
  });

  it("shows their answers once the draft is settled", () => {
    const mine = typing("3,5");
    const item = checkItem("a", { temp: 3.5 });

    expect(entryView(one, mine, savedRecord(item), false)).toEqual({
      shown: mine,
      isTyped: false,
      clash: null,
      isSuperseded: true,
    });

    const { drafts } = settle({ a: mine }, today([item]));

    expect(entryView(one, drafts.a, savedRecord(item), false)).toEqual({
      shown: draftFromRecord(one, savedRecord(item)),
      isTyped: false,
      clash: null,
      isSuperseded: false,
    });
  });

  it("leaves the field alone while typing passes through their answer", () => {
    const scale: FormContext = {
      definition: {
        correctiveAction: "required_on_fail",
        fields: [{ ...reading, parameter: "weight_kg", unit: "kilograms" }],
      },
      limits,
      separator: ",",
    };
    const theirs = record(scale, { temp: 3 });
    let mine = held(scale, null, { temp: 3 });

    for (const key of [",", "0", "5"]) {
      const shown = entryView(scale, mine, theirs, false).shown.values.temp;
      if (shown?.type !== "measurement") throw new Error("No reading shown");
      const digits = sanitizeMeasurementDraft(
        shown.digits + key,
        ",",
        "kilograms",
      );
      mine = {
        ...mine,
        values: { temp: { type: "measurement", sign: 1, digits } },
      };
    }

    expect(mine.values.temp).toMatchObject({ digits: "3,05" });
    expect(entryView(scale, mine, theirs, false).clash).toBe(theirs);
  });

  it("leaves an emptied field empty", () => {
    const view = entryView(one, typing(""), theirs, false);

    expect(view.shown.values.temp).toMatchObject({ digits: "" });
    expect(view).toMatchObject({ isTyped: false, clash: null });
  });

  it("never shows a clash while saving", () => {
    for (const mine of [typing("4,1"), typing("3,5")]) {
      const view = entryView(one, mine, theirs, true);

      expect(view).toMatchObject({ isTyped: true, clash: null });
      expect(view.shown.values).toEqual(mine.values);
    }
  });

  it("gives way to their record once I correct mine to the same answer", () => {
    const before = typing("4,1");
    const after = typing("3,5");

    expect(entryView(one, before, theirs, false)).toMatchObject({
      clash: theirs,
      isSuperseded: false,
    });
    expect(entryView(one, after, theirs, false)).toMatchObject({
      clash: null,
      isSuperseded: true,
    });
  });

  it("gives way to their record once I untick my only corrective action", () => {
    const optional: FormContext = {
      ...one,
      definition: { ...ONE_READING, correctiveAction: "optional" },
    };
    const failed = record(
      optional,
      { temp: 7 },
      { corrective: { answerIds: ["a_moved"], note: "" } },
    );
    const mine = (answerIds: string[]) =>
      held(optional, null, { temp: 7 }, { answerIds });

    expect(
      entryView(optional, mine(["a_called"]), failed, false),
    ).toMatchObject({ clash: failed, isSuperseded: false });
    expect(entryView(optional, mine([]), failed, false)).toMatchObject({
      clash: null,
      isSuperseded: true,
    });
  });

  it("doesn't give way to the record I started from, or to none", () => {
    for (const digits of ["4,1", "3,5"]) {
      expect(
        entryView(one, typing(digits, theirs), theirs, false).isSuperseded,
      ).toBe(false);
      expect(
        entryView(one, typing(digits, theirs), null, false).isSuperseded,
      ).toBe(false);
    }
    expect(entryView(one, typing("3,5"), null, false).isSuperseded).toBe(false);
  });

  it("doesn't give way while saving", () => {
    expect(entryView(one, typing("3,5"), theirs, true).isSuperseded).toBe(
      false,
    );
  });
});

describe("isUneditedTheirs", () => {
  const maria = { id: "maria", firstName: "Maria", lastName: "Petrova" };
  const theirs = checkItem("a", { temp: 3.5 }, [], { completedBy: maria });

  it("is a colleague's record that I haven't edited", () => {
    expect(isUneditedTheirs(one, undefined, theirs, "me")).toBe(true);
    expect(
      isUneditedTheirs(one, typing("3,6", savedRecord(theirs)), theirs, "me"),
    ).toBe(false);
  });

  it("is still theirs once I have typed their answer back", () => {
    for (const digits of ["3,5", "3,50"]) {
      expect(
        isUneditedTheirs(
          one,
          typing(digits, savedRecord(theirs)),
          theirs,
          "me",
        ),
      ).toBe(true);
    }
  });

  it("is no longer theirs with a corrective action added", () => {
    const failed = checkItem("a", { temp: 9 }, [], { completedBy: maria });
    const base = savedRecord(failed);

    expect(isUneditedTheirs(one, held(one, base), failed, "me")).toBe(true);
    expect(
      isUneditedTheirs(
        one,
        held(one, base, {}, { answerIds: ["a_moved"] }),
        failed,
        "me",
      ),
    ).toBe(false);
  });

  it("is not my own record, nor an unfilled check", () => {
    expect(isUneditedTheirs(one, undefined, theirs, "maria")).toBe(false);
    expect(isUneditedTheirs(one, undefined, checkItem("a"), "me")).toBe(false);
  });
});
