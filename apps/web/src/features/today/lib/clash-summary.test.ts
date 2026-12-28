import {
  evaluateAnswers,
  type AnswersInput,
  type FormDefinition,
  type TodayCheckItem,
} from "@haccp/shared";
import { describe, expect, it } from "vitest";
import type { AnswerFormatters } from "@/features/checks/lib/answer-summary";
import { clashSummary } from "./clash-summary";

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
