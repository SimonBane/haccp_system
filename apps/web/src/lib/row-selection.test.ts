import { describe, expect, it } from "vitest";
import { toggleRowSelection } from "./row-selection";

const rows = ["a", "b", "c", "d", "e"];

describe("toggleRowSelection", () => {
  it("toggles the one row without shift", () => {
    expect([
      ...toggleRowSelection(new Set(["a"]), rows, "c", {
        anchor: "a",
        extend: false,
      }),
    ]).toEqual(["a", "c"]);
  });

  it("selects every row from the anchor to the clicked one with shift", () => {
    expect(
      [
        ...toggleRowSelection(new Set(["b"]), rows, "e", {
          anchor: "b",
          extend: true,
        }),
      ].sort(),
    ).toEqual(["b", "c", "d", "e"]);
  });

  it("selects upwards just the same", () => {
    expect(
      [
        ...toggleRowSelection(new Set(["d"]), rows, "a", {
          anchor: "d",
          extend: true,
        }),
      ].sort(),
    ).toEqual(["a", "b", "c", "d"]);
  });

  it("clears the range when the clicked row was already selected", () => {
    expect([
      ...toggleRowSelection(new Set(["a", "b", "c", "d"]), rows, "c", {
        anchor: "a",
        extend: true,
      }),
    ]).toEqual(["d"]);
  });

  it("falls back to one row when the anchor is no longer listed", () => {
    expect([
      ...toggleRowSelection(new Set(), rows, "c", {
        anchor: "gone",
        extend: true,
      }),
    ]).toEqual(["c"]);
  });
});
