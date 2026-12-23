import { describe, expect, it } from "vitest";
import { withColumnFilter } from "./client-filters";

const status = { id: "status", value: ["active"] };

describe("withColumnFilter", () => {
  it("adds a filter and keeps the others", () => {
    expect(withColumnFilter([status], "name", "main")).toEqual([
      status,
      { id: "name", value: "main" },
    ]);
  });

  it("replaces the column's own filter", () => {
    expect(
      withColumnFilter([{ id: "name", value: "ma" }], "name", "main"),
    ).toEqual([{ id: "name", value: "main" }]);
  });

  it.each([undefined, "", []])("removes the filter for %j", (value) => {
    expect(
      withColumnFilter([{ id: "name", value: "main" }, status], "name", value),
    ).toEqual([status]);
  });
});
