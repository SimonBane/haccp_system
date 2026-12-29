import {
  evaluateAnswers,
  type AnswersInput,
  type FormDefinition,
  type TodayCheckItem,
} from "@haccp/shared";
import { describe, expect, it } from "vitest";
import type { AnswerFormatters } from "@/features/checks/lib/answer-summary";
import {
  clashSummary,
  compareLoneAnswer,
  compareRecords,
  draftAsRecord,
  sharedName,
} from "./clash-summary";

const format: AnswerFormatters = {
  measurement: (value) => `${value} °C`,
  date: (value) => value,
  yes: "Yes",
  no: "No",
  empty: "—",
};

const reading = {
  id: "temp",
  type: "measurement",
  label: "Temperature",
  required: true,
  parameter: "temperature",
  unit: "celsius",
  limits: { min: 0, max: 4 },
} as const;

const ONE: FormDefinition = { correctiveAction: "optional", fields: [reading] };

const SEVERAL: FormDefinition = {
  correctiveAction: "optional",
  fields: [
    reading,
    {
      id: "comment",
      type: "text",
      label: "Comment",
      required: false,
      multiline: false,
    },
    { id: "door", type: "checkbox", label: "Door closed", required: false },
  ],
};

const MOVED: TodayCheckItem["corrective"] = {
  answers: [{ id: "a_moved", label: "Moved stock" }],
  note: "Door open",
};

function summary(
  definition: FormDefinition,
  answers: AnswersInput,
  overrides: Partial<Parameters<typeof clashSummary>[0]> = {},
  corrective: TodayCheckItem["corrective"] = null,
) {
  return clashSummary({
    checkItem: {
      values: evaluateAnswers(definition, {}, answers).values,
      corrective,
      completedBy: { id: "maria", firstName: "Maria", lastName: "" },
    },
    definition,
    differing: ["temp"],
    currentUserId: "me",
    name: "Maria",
    format,
    ...overrides,
  });
}

describe("clashSummary", () => {
  it("puts the answer to a lone question in the sentence", () => {
    expect(summary(ONE, { temp: 3.5 })).toEqual({
      sentence: "theirsAnswer",
      name: "Maria",
      answer: "3.5 °C",
      lines: [],
      action: null,
    });
  });

  it("lists only the differing answers of several, in the form's order", () => {
    const { sentence, answer, lines } = summary(
      SEVERAL,
      { temp: 3.5, door: true },
      { differing: ["comment", "temp"] },
    );

    expect({ sentence, answer }).toEqual({ sentence: "theirs", answer: "" });
    expect(lines.map((line) => [line.label, line.text])).toEqual([
      ["Temperature", "3.5 °C"],
      ["Comment", "—"],
    ]);
  });

  it("says it is mine when I saved it on another device", () => {
    expect(
      summary(ONE, { temp: 3.5 }, { currentUserId: "maria" }).sentence,
    ).toBe("yoursAnswer");
    expect(
      summary(SEVERAL, { temp: 3.5 }, { currentUserId: "maria" }).sentence,
    ).toBe("yours");
  });

  it("has no name when none is stored", () => {
    expect(summary(ONE, { temp: 3.5 }, { name: "" })).toMatchObject({
      sentence: "theirsAnswer",
      name: null,
    });
  });

  it("shows their corrective action", () => {
    expect(summary(ONE, { temp: 7 }, {}, MOVED).action).toBe(
      "Moved stock, Door open",
    );
  });

  it("shows the action when only that differs, even if they have none", () => {
    const only = { differing: [] };

    expect(summary(SEVERAL, { temp: 7 }, only, MOVED)).toMatchObject({
      lines: [],
      action: "Moved stock, Door open",
    });
    expect(summary(SEVERAL, { temp: 7 }, only)).toMatchObject({
      lines: [],
      action: "—",
    });
  });
});

const LIMITS = { temp: { min: 0, max: 4 } };

describe("compareRecords", () => {
  function record(
    definition: FormDefinition,
    answers: AnswersInput,
    corrective: TodayCheckItem["corrective"] = null,
  ) {
    const { values } = evaluateAnswers(definition, LIMITS, answers);
    return { values, corrective };
  }

  it("puts only the questions that differ beside each other", () => {
    expect(
      compareRecords({
        definition: SEVERAL,
        current: record(SEVERAL, { temp: 3.5, comment: "Full", door: true }),
        mine: record(SEVERAL, { temp: 7, door: true }),
        differing: ["temp", "comment"],
        actionLabel: "Action",
        format,
      }),
    ).toEqual([
      {
        key: "temp",
        label: "Temperature",
        isReading: true,
        current: { text: "3.5 °C", fails: false },
        mine: { text: "7 °C", fails: true },
      },
      {
        key: "comment",
        label: "Comment",
        isReading: false,
        current: { text: "Full", fails: false },
        mine: { text: "—", fails: false },
      },
    ]);
  });

  it("adds the corrective actions, also when only one has one", () => {
    const rows = compareRecords({
      definition: ONE,
      current: record(ONE, { temp: 7 }, MOVED),
      mine: record(ONE, { temp: 7 }),
      differing: [],
      actionLabel: "Action",
      format,
    });

    expect(rows.map((row) => row.key)).toEqual(["temp", "action"]);
    expect(rows[1]).toMatchObject({
      label: "Action",
      current: { text: "Moved stock, Door open" },
      mine: { text: "—" },
    });
  });
});

describe("compareLoneAnswer", () => {
  const values = (temp: number) =>
    evaluateAnswers(ONE, LIMITS, { temp }).values;

  it("puts both answers beside each other, each with its own action", () => {
    expect(
      compareLoneAnswer({
        definition: ONE,
        current: { values: values(7), corrective: MOVED },
        mine: { values: values(3), corrective: null },
        format,
      }),
    ).toEqual({
      current: { text: "7 °C", fails: true, action: "Moved stock, Door open" },
      mine: { text: "3 °C", fails: false, action: null },
    });
  });

  it("shows an emptied answer as empty", () => {
    const { mine } = compareLoneAnswer({
      definition: ONE,
      current: { values: values(3), corrective: null },
      mine: { values: {}, corrective: null },
      format,
    });

    expect(mine).toEqual({ text: "—", fails: false, action: null });
  });
});

describe("sharedName", () => {
  it("is the name only when one person saved every record", () => {
    expect(sharedName(["Maria", "Maria"])).toBe("Maria");
    expect(sharedName(["Maria", "Ivan"])).toBeNull();
  });
});

describe("draftAsRecord", () => {
  const draft = (digits: string) => ({
    values: { temp: { type: "measurement", sign: 1, digits } as const },
    answerIds: [],
    note: "Door open",
  });

  it("has the action only when the answer fails", () => {
    const form = { definition: ONE, limits: LIMITS };

    expect(draftAsRecord(form, draft("7")).corrective?.note).toBe("Door open");
    expect(draftAsRecord(form, draft("3")).corrective).toBeNull();
  });
});
