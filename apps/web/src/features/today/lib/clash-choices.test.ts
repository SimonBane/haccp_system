import { describe, expect, it } from "vitest";
import {
  chooseAll,
  chooseOne,
  choiceOf,
  sortChoices,
  type ClashToChoose,
} from "./clash-choices";

const SAVED = "2026-12-28T08:42:00.000Z";
const LATER = "2026-12-28T08:45:00.000Z";

function clash(
  key: string,
  overrides: Partial<ClashToChoose> = {},
): ClashToChoose {
  return { key, recordedAt: SAVED, canReplace: true, ...overrides };
}

const A = clash("a");
const B = clash("b");
const C = clash("c");

describe("choiceOf", () => {
  it("starts empty", () => {
    expect(choiceOf({}, A)).toBeNull();
  });

  it("forgets a choice about a record that was replaced since", () => {
    const choices = chooseOne({}, A, "mine");

    expect(choiceOf(choices, A)).toBe("mine");
    expect(choiceOf(choices, clash("a", { recordedAt: LATER }))).toBeNull();
  });

  it("drops mine once mine can't be saved", () => {
    const choices = chooseOne({}, A, "mine");

    expect(choiceOf(choices, clash("a", { canReplace: false }))).toBeNull();
  });
});

describe("chooseAll", () => {
  it("fills in every row, also over an earlier choice", () => {
    const choices = chooseAll(chooseOne({}, A, "mine"), [A, B], "current");

    expect([A, B].map((row) => choiceOf(choices, row))).toEqual([
      "current",
      "current",
    ]);
  });

  it("leaves a row alone where mine can't be saved", () => {
    const locked = clash("b", { canReplace: false });
    const choices = chooseAll(
      chooseOne({}, locked, "current"),
      [A, locked],
      "mine",
    );

    expect(choiceOf(choices, A)).toBe("mine");
    expect(choiceOf(choices, locked)).toBe("current");
  });
});

describe("sortChoices", () => {
  it("splits the rows by what stays and lists those still to choose", () => {
    const choices = chooseOne(chooseOne({}, A, "current"), C, "mine");

    expect(sortChoices(choices, [A, B, C])).toEqual({
      kept: ["a"],
      replaced: ["c"],
      left: ["b"],
    });
  });
});
