import {
  CORRECTIVE_ACTION_MODE,
  CORRECTIVE_MAX_ANSWERS,
  formDefinitionSchema,
  getStarterChecks,
} from "@haccp/shared";
import { describe, expect, it } from "vitest";
import {
  addCorrectiveAnswer,
  BUILDER_LIMITS,
  chooseCategory,
  correctiveNoteShown,
  withCorrectiveOn,
  createBuilderField,
  duplicateField,
  failRules,
  insertField,
  emptyBuilderState,
  hasBuilderIssues,
  mintElementId,
  moveField,
  moveFieldTo,
  restoreField,
  sameBuilderState,
  sameDefinition,
  seedCorrectiveAnswers,
  starterBuilderState,
  toBuilderState,
  toDefinition,
  validateBuilder,
  type BuilderState,
} from "./check-builder";

const OPTION_LABELS: [string, string] = ["Yes", "No"];

function measurementField() {
  const field = createBuilderField("measurement", new Set(), {
    optionLabels: OPTION_LABELS,
  });
  if (field.type !== "measurement") throw new Error("expected a measurement");
  return field;
}

describe("mintElementId", () => {
  it("mints ids the shared schema accepts and avoids taken ones", () => {
    const id = mintElementId("f", new Set());

    expect(id).toMatch(/^f_[0-9a-f]{8}$/);
    expect(mintElementId("o", new Set([id]))).not.toBe(id);
  });
});

describe("toBuilderState and toDefinition", () => {
  it("round-trips every starter form without a change", () => {
    for (const starter of getStarterChecks("bg")) {
      const state = toBuilderState(starter, ",");

      expect(hasBuilderIssues(validateBuilder(state))).toBe(false);
      expect(sameDefinition(toDefinition(state), starter.definition)).toBe(
        true,
      );
    }
  });

  it("starts a new measurement as a temperature in °C", () => {
    expect(measurementField()).toMatchObject({
      parameter: "temperature",
      unit: "celsius",
    });
  });

  it("parses limits typed with a decimal comma and leaves blanks open-ended", () => {
    const field = measurementField();
    const state: BuilderState = {
      ...emptyBuilderState(),
      name: "Hot holding",
      category: "temperature",
      fields: [
        {
          ...field,
          label: " Core temperature ",
          limits: { min: "62,5", max: "" },
        },
      ],
    };

    const definition = toDefinition(state);

    expect(definition.fields[0]).toMatchObject({
      label: "Core temperature",
      limits: { min: 62.5, max: null },
    });
    expect(formDefinitionSchema.safeParse(definition).success).toBe(true);
  });

  it("drops a blank help text instead of saving an empty string", () => {
    const field = createBuilderField("checkbox", new Set(), {
      optionLabels: OPTION_LABELS,
    });

    const definition = toDefinition({
      ...emptyBuilderState(),
      fields: [{ ...field, label: "Door closed", help: "   " }],
    });

    expect(definition.fields[0]).not.toHaveProperty("help");
  });
});

describe("validateBuilder", () => {
  it("points at the form settings and each field that needs fixing", () => {
    const measurement = measurementField();
    const choice = createBuilderField("choice", new Set(), {
      optionLabels: ["", "No"],
    });
    const state: BuilderState = {
      ...emptyBuilderState(),
      fields: [
        { ...measurement, label: "Temp", limits: { min: "8", max: "4" } },
        choice,
      ],
    };

    expect(validateBuilder(state)).toEqual({
      name: true,
      category: true,
      appliesTo: true,
      byField: {
        [measurement.id]: { limits: "order" },
        [choice.id]: { label: true, optionLabels: [0] },
      },
    });
  });

  it("rejects a limit beyond the unit's range or precision", () => {
    const field = measurementField();
    const state: BuilderState = {
      ...emptyBuilderState(),
      name: "pH",
      category: "hygiene",
      fields: [
        { ...field, label: "pH", unit: "ph", limits: { min: "", max: "15" } },
      ],
    };

    expect(validateBuilder(state).byField[field.id]).toEqual({ limits: "max" });
  });

  it("requires what the form is filled in for", () => {
    expect(
      validateBuilder({
        ...emptyBuilderState(),
        name: "x",
        category: "hygiene",
        appliesTo: "",
      }).appliesTo,
    ).toBe(true);
    expect(
      validateBuilder({
        ...emptyBuilderState(),
        name: "x",
        category: "hygiene",
        appliesTo: "location",
      }).appliesTo,
    ).toBeUndefined();
  });

  it("requires at least one field", () => {
    expect(
      validateBuilder({
        ...emptyBuilderState(),
        name: "x",
        category: "hygiene",
      }).fields,
    ).toBe("empty");
  });
});

describe("moveField", () => {
  it("swaps neighbours and ignores moves past either end", () => {
    const fields = ["a", "b", "c"].map((id) => ({
      id,
      type: "checkbox" as const,
      label: id,
      required: false,
    }));

    expect(moveField(fields, 1, -1).map((field) => field.id)).toEqual([
      "b",
      "a",
      "c",
    ]);
    expect(moveField(fields, 2, 1).map((field) => field.id)).toEqual([
      "a",
      "b",
      "c",
    ]);
  });
});

describe("moveFieldTo", () => {
  const fields = ["a", "b", "c", "d"].map((id) => ({
    id,
    type: "checkbox" as const,
    label: id,
    required: false,
  }));
  const ids = (list: readonly { id: string }[]) =>
    list.map((field) => field.id);

  it("lands a dragged field at the drop position, up or down the list", () => {
    expect(ids(moveFieldTo(fields, "a", 2))).toEqual(["b", "c", "a", "d"]);
    expect(ids(moveFieldTo(fields, "d", 0))).toEqual(["d", "a", "b", "c"]);
  });

  it("clamps past either end and ignores a field that is gone", () => {
    expect(ids(moveFieldTo(fields, "b", 99))).toEqual(["a", "c", "d", "b"]);
    expect(ids(moveFieldTo(fields, "c", -1))).toEqual(["c", "a", "b", "d"]);
    expect(ids(moveFieldTo(fields, "f_gone", 0))).toEqual(["a", "b", "c", "d"]);
  });
});

describe("sameDefinition", () => {
  it("ignores key order but not field order", () => {
    const [goodsIn] = getStarterChecks("en").filter(
      (form) => form.key === "goods_in",
    );
    const definition = goodsIn.definition;
    const reordered = {
      ...definition,
      fields: [...definition.fields].reverse(),
    };
    const rekeyed = {
      corrective: definition.corrective,
      fields: definition.fields,
      correctiveAction: definition.correctiveAction,
    };

    expect(sameDefinition(definition, rekeyed)).toBe(true);
    expect(sameDefinition(definition, reordered)).toBe(false);
  });
});

function checkboxField(label: string) {
  return {
    ...createBuilderField("checkbox", new Set(), {
      optionLabels: OPTION_LABELS,
    }),
    label,
  };
}

function choiceField() {
  const field = createBuilderField("choice", new Set(), {
    optionLabels: OPTION_LABELS,
  });
  if (field.type !== "choice") throw new Error("expected a choice");
  return field;
}

describe("insertField", () => {
  const first = checkboxField("First");
  const second = checkboxField("Second");
  const added = checkboxField("Added");

  it("places the new field right after the selected one", () => {
    expect(
      insertField([first, second], first.id, added).map((f) => f.label),
    ).toEqual(["First", "Added", "Second"]);
  });

  it("appends when nothing is selected or the selection is gone", () => {
    expect(insertField([first], null, added).map((f) => f.label)).toEqual([
      "First",
      "Added",
    ]);
    expect(insertField([first], "f_gone", added).map((f) => f.label)).toEqual([
      "First",
      "Added",
    ]);
  });
});

describe("restoreField", () => {
  const first = checkboxField("First");
  const second = checkboxField("Second");
  const deleted = checkboxField("Deleted");
  const labels = (list: readonly { label: string }[]) =>
    list.map((f) => f.label);

  it("puts a deleted field back where it was", () => {
    expect(labels(restoreField([first, second], deleted, 0))).toEqual([
      "Deleted",
      "First",
      "Second",
    ]);
    expect(labels(restoreField([first, second], deleted, 1))).toEqual([
      "First",
      "Deleted",
      "Second",
    ]);
    expect(labels(restoreField([first, second], deleted, 2))).toEqual([
      "First",
      "Second",
      "Deleted",
    ]);
  });

  it("appends when the list has shrunk past its old position", () => {
    expect(labels(restoreField([first], deleted, 5))).toEqual([
      "First",
      "Deleted",
    ]);
  });

  it("leaves the list alone when the field is already back", () => {
    const fields = [first, deleted];
    expect(restoreField(fields, deleted, 0)).toBe(fields);
  });

  it("leaves the list alone once the form is full again", () => {
    const full = Array.from({ length: BUILDER_LIMITS.maxFields }, (_, i) =>
      checkboxField(`Field ${i}`),
    );
    expect(restoreField(full, deleted, 0)).toBe(full);
  });
});

describe("duplicateField", () => {
  it("mints a new field id and new option ids, keeping everything else", () => {
    const original = { ...choiceField(), label: "Packaging intact" };

    const copy = duplicateField(
      original,
      new Set([original.id]),
      "Packaging intact (copy)",
    );

    if (copy.type !== "choice") throw new Error("expected a choice");
    expect(copy.id).not.toBe(original.id);
    expect(copy.label).toBe("Packaging intact (copy)");
    expect(copy.options.map((o) => o.label)).toEqual(["Yes", "No"]);
    expect(copy.options.map((o) => o.fails)).toEqual([false, true]);
    expect(
      copy.options.some((o) => original.options.some((p) => p.id === o.id)),
    ).toBe(false);
    expect(new Set(copy.options.map((o) => o.id)).size).toBe(2);
  });
});

describe("failRules", () => {
  it("lists measurement limits and failing options, in field order", () => {
    const temperature = {
      ...measurementField(),
      label: "Air temperature",
      limits: { min: "0", max: "4,5" },
    };
    const storage = { ...choiceField(), label: "Packaging intact" };

    expect(failRules([temperature, storage])).toEqual([
      {
        kind: "limits",
        fieldId: temperature.id,
        label: "Air temperature",
        unit: "celsius",
        limits: { min: 0, max: 4.5 },
      },
      {
        kind: "options",
        fieldId: storage.id,
        label: "Packaging intact",
        options: ["No"],
      },
    ]);
  });

  it("leaves out unlabelled fields, open measurements and invalid limits", () => {
    const open = { ...measurementField(), label: "Probe" };
    const unlabelled = {
      ...measurementField(),
      limits: { min: "0", max: "5" },
    };
    const inverted = {
      ...measurementField(),
      label: "Inverted",
      limits: { min: "5", max: "0" },
    };
    const neverFails = {
      ...choiceField(),
      label: "Chemical",
      options: choiceField().options.map((o) => ({ ...o, fails: false })),
    };

    expect(failRules([open, unlabelled, inverted, neverFails])).toEqual([]);
  });
});

describe("sameBuilderState", () => {
  it("ignores key order but not values", () => {
    const state: BuilderState = {
      ...emptyBuilderState(),
      name: "Fridge",
      category: "temperature",
    };
    const reordered = Object.fromEntries(
      Object.entries(state).reverse(),
    ) as BuilderState;

    expect(sameBuilderState(state, reordered)).toBe(true);
    expect(sameBuilderState(state, { ...state, name: "Freezer" })).toBe(false);
  });
});

describe("corrective settings", () => {
  const withAnswers = (labels: string[], allowNote = true): BuilderState => ({
    ...emptyBuilderState(),
    correctiveAction: CORRECTIVE_ACTION_MODE.REQUIRED_ON_FAIL,
    corrective: {
      answers: labels.map((label, index) => ({ id: `a_${index}`, label })),
      multiple: false,
      allowNote,
    },
  });

  it("reads a definition without settings as note-only", () => {
    const state = toBuilderState(
      {
        name: "Old form",
        category: "cleaning",
        appliesTo: "location",
        definition: { fields: [], correctiveAction: "optional" },
      },
      ".",
    );

    expect(state.corrective).toEqual({
      answers: [],
      multiple: true,
      allowNote: true,
    });
  });

  it("publishes trimmed answers with their ids and settings", () => {
    expect(
      toDefinition(withAnswers([" Moved product "], false)).corrective,
    ).toEqual({
      answers: [{ id: "a_0", label: "Moved product" }],
      multiple: false,
      allowNote: false,
    });
  });

  it("needs an answer or the note once corrective action is on", () => {
    const issues = validateBuilder(withAnswers([], false));

    expect(issues.correctiveEmpty).toBe(true);
    expect(hasBuilderIssues(issues)).toBe(true);
    expect(validateBuilder(withAnswers([], true)).correctiveEmpty).toBe(
      undefined,
    );
    expect(
      validateBuilder(withAnswers(["Moved product"], false)).correctiveEmpty,
    ).toBeUndefined();
    expect(
      validateBuilder({ ...withAnswers([], false), correctiveAction: "off" })
        .correctiveEmpty,
    ).toBeUndefined();
  });

  it("publishes a valid definition while corrective action is off with nothing set", () => {
    const state: BuilderState = {
      ...withAnswers(["  "], false),
      correctiveAction: "off",
    };

    expect(formDefinitionSchema.safeParse(toDefinition(state)).success).toBe(
      true,
    );
  });

  it("turns corrective action on with several answers and the note both off", () => {
    const state: BuilderState = {
      ...emptyBuilderState(),
      corrective: {
        answers: [{ id: "a_0", label: "Moved product" }],
        multiple: true,
        allowNote: true,
      },
    };

    expect(withCorrectiveOn(state)).toEqual({
      correctiveAction: "required_on_fail",
      corrective: {
        answers: [{ id: "a_0", label: "Moved product" }],
        multiple: false,
        allowNote: false,
      },
    });
  });

  it("starts a blank form with several answers and the note off", () => {
    expect(emptyBuilderState().corrective).toEqual({
      answers: [],
      multiple: false,
      allowNote: false,
    });
  });

  it("still lets staff write a note on a form with no answers, as the API does", () => {
    expect(
      correctiveNoteShown({ answers: [], multiple: false, allowNote: false }),
    ).toBe(true);
  });

  it("flags answers with a blank label", () => {
    const issues = validateBuilder(withAnswers(["Moved product", "  "]));

    expect(issues.correctiveLabels).toEqual([1]);
    expect(hasBuilderIssues(issues)).toBe(true);
  });

  it("ignores blank answers while corrective action is off, and does not publish them", () => {
    const state: BuilderState = {
      ...withAnswers(["Moved product", "  "]),
      correctiveAction: "off",
    };

    expect(validateBuilder(state).correctiveLabels).toBeUndefined();
    expect(toDefinition(state)).toMatchObject({
      correctiveAction: "off",
      corrective: { answers: [{ id: "a_0", label: "Moved product" }] },
    });
    expect(formDefinitionSchema.safeParse(toDefinition(state)).success).toBe(
      true,
    );
  });

  it("opens an optional form as required, since the builder only turns it on or off", () => {
    const source = {
      name: "Old form",
      category: "cleaning" as const,
      appliesTo: "location" as const,
    };

    expect(
      toBuilderState(
        { ...source, definition: { fields: [], correctiveAction: "optional" } },
        ".",
      ).correctiveAction,
    ).toBe("required_on_fail");
    expect(
      toBuilderState(
        { ...source, definition: { fields: [], correctiveAction: "off" } },
        ".",
      ).correctiveAction,
    ).toBe("off");
  });

  it("keeps a duplicate's kind and corrective settings", () => {
    const state = toBuilderState(
      {
        name: "Fridge check",
        category: "temperature",
        appliesTo: "per_item",
        definition: {
          fields: [],
          correctiveAction: "required_on_fail",
          corrective: {
            answers: [{ id: "a_0", label: "Moved product" }],
            multiple: false,
            allowNote: false,
          },
        },
      },
      ".",
    );

    expect(state).toMatchObject({
      appliesTo: "per_item",
      correctiveAction: "required_on_fail",
      corrective: {
        answers: [{ id: "a_0", label: "Moved product" }],
        multiple: false,
        allowNote: false,
      },
    });
  });

  it("adds answers with fresh ids, up to the limit", () => {
    let corrective = emptyBuilderState().corrective;
    for (let index = 0; index < CORRECTIVE_MAX_ANSWERS + 2; index += 1) {
      corrective = addCorrectiveAnswer(corrective, `Answer ${index}`);
    }

    expect(corrective.answers).toHaveLength(CORRECTIVE_MAX_ANSWERS);
    expect(new Set(corrective.answers.map((answer) => answer.id)).size).toBe(
      CORRECTIVE_MAX_ANSWERS,
    );
  });

  it("seeds a new form's answers and leaves existing ones alone", () => {
    const seeded = seedCorrectiveAnswers(emptyBuilderState(), [
      "Moved product",
      "Notified manager",
    ]);

    expect(seeded.corrective.answers.map((answer) => answer.label)).toEqual([
      "Moved product",
      "Notified manager",
    ]);
    expect(seedCorrectiveAnswers(seeded, ["Called service"])).toBe(seeded);
  });

  it("seeds answers when a blank form gets its first category, not when it changes", () => {
    const first = chooseCategory(emptyBuilderState(), "temperature", [
      "Moved product",
    ]);
    expect(first.category).toBe("temperature");
    expect(first.corrective.answers.map((answer) => answer.label)).toEqual([
      "Moved product",
    ]);

    const cleared = {
      ...first,
      corrective: { ...first.corrective, answers: [] },
    };
    const switched = chooseCategory(cleared, "cleaning", ["Cleaned again"]);
    expect(switched.category).toBe("cleaning");
    expect(switched.corrective.answers).toEqual([]);
  });
});

describe("new-check defaults", () => {
  it("starts a blank check with nothing chosen and corrective action off", () => {
    const state = emptyBuilderState();
    expect(state.appliesTo).toBe("");
    expect(state.correctiveAction).toBe(CORRECTIVE_ACTION_MODE.OFF);
  });

  it("leaves when-needed to the check's plan", () => {
    expect(emptyBuilderState()).not.toHaveProperty("onDemand");
  });

  describe("starterBuilderState", () => {
    const starters = getStarterChecks("en");
    const temperature = starters.find(
      (starter) => starter.key === "temperature_check",
    )!;
    const cleaning = starters.find((starter) => starter.key === "cleaning")!;

    it("keeps a starter's own corrective answers on, untouched by the seed", () => {
      const state = starterBuilderState(temperature, ".", ["Adjusted"]);
      expect(state.appliesTo).toBe(temperature.appliesTo);
      expect(state.correctiveAction).toBe(
        CORRECTIVE_ACTION_MODE.REQUIRED_ON_FAIL,
      );
      expect(state.corrective).toEqual(temperature.definition.corrective);
    });

    it("leaves a starter without answers off and seeds its category's", () => {
      const state = starterBuilderState(cleaning, ".", [
        "Adjusted",
        "Discarded",
      ]);
      expect(state.correctiveAction).toBe(CORRECTIVE_ACTION_MODE.OFF);
      expect(state.corrective.answers.map((answer) => answer.label)).toEqual([
        "Adjusted",
        "Discarded",
      ]);
    });
  });
});
