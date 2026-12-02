import { describe, expect, it } from "vitest";
import { correctiveFields, savedCorrective } from "./corrective-action";

describe("savedCorrective", () => {
  it("returns the answers by id and the note as they were entered", () => {
    expect(
      savedCorrective({
        corrective: {
          answers: [{ id: "a_moved", label: "Moved product" }],
          note: "Door was open",
        },
      }),
    ).toEqual({ answerIds: ["a_moved"], note: "Door was open" });
  });

  it("returns an empty note when only answers were picked", () => {
    expect(
      savedCorrective({
        corrective: {
          answers: [{ id: "a_moved", label: "Moved product" }],
          note: null,
        },
      }),
    ).toEqual({ answerIds: ["a_moved"], note: "" });
  });

  it("returns nothing for a record with no corrective action", () => {
    expect(savedCorrective({ corrective: null })).toBeNull();
  });
});

describe("correctiveFields", () => {
  it("sends the note trimmed and the answers by id", () => {
    expect(
      correctiveFields({ answerIds: ["a_moved"], note: "  Door seal torn " }),
    ).toEqual({
      correctiveNote: "Door seal torn",
      correctiveAnswerIds: ["a_moved"],
    });
  });

  it("sends nothing for a passing check or an empty answer", () => {
    expect(correctiveFields(undefined)).toEqual({});
    expect(correctiveFields({ answerIds: [], note: "  " })).toEqual({
      correctiveNote: undefined,
      correctiveAnswerIds: undefined,
    });
  });
});
