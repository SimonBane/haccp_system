import type { CheckResponse, CheckScheduleResponse } from "@haccp/shared";
import { describe, expect, it } from "vitest";
import { checkMode, filterCheckRows, toCheckRows } from "./check-rows";

function schedule(id: string, checkId: string): CheckScheduleResponse {
  return { id, checkId } as CheckScheduleResponse;
}

function check(
  id: string,
  overrides: {
    onDemand?: boolean;
    schedules?: CheckScheduleResponse[];
    name?: string;
  } = {},
): CheckResponse {
  return {
    check: {
      id,
      name: overrides.name ?? id,
      onDemand: overrides.onDemand ?? false,
    },
    schedules: overrides.schedules ?? [],
  } as CheckResponse;
}

describe("checkMode", () => {
  it("is on demand whatever the schedules, else scheduled only with one", () => {
    expect(checkMode({ onDemand: true }, 0)).toBe("on_demand");
    expect(checkMode({ onDemand: false }, 2)).toBe("scheduled");
    expect(checkMode({ onDemand: false }, 0)).toBe("unscheduled");
  });
});

describe("toCheckRows", () => {
  it("keeps each check's own schedules, several included, in the list's order", () => {
    const rows = toCheckRows([
      check("fridge", {
        schedules: [schedule("s1", "fridge"), schedule("s2", "fridge")],
      }),
      check("cleaning"),
    ]);

    expect(
      rows.map((row) => [
        row.check.id,
        row.schedules.map((s) => s.id),
        row.mode,
      ]),
    ).toEqual([
      ["fridge", ["s1", "s2"], "scheduled"],
      ["cleaning", [], "unscheduled"],
    ]);
  });

  it("maps a check to its mode", () => {
    expect(toCheckRows([check("a", { onDemand: true })])[0]?.mode).toBe(
      "on_demand",
    );
    expect(
      toCheckRows([check("a", { schedules: [schedule("s1", "a")] })])[0]?.mode,
    ).toBe("scheduled");
    expect(toCheckRows([check("a")])[0]?.mode).toBe("unscheduled");
  });

  it("has no notion of other locations", () => {
    expect(toCheckRows([check("a")])[0]).not.toHaveProperty("elsewhereCount");
  });
});

describe("filterCheckRows", () => {
  const rows = toCheckRows([
    check("a", { name: "Температура в хладилник" }),
    check("b", { name: "Fridge temperature" }),
    check("c", { name: "Почистване" }),
  ]);

  it("matches part of the name in any case, Cyrillic included", () => {
    expect(
      filterCheckRows(rows, "  ТЕМПЕРАТУРА ").map((r) => r.check.id),
    ).toEqual(["a"]);
    expect(filterCheckRows(rows, "temp").map((r) => r.check.id)).toEqual(["b"]);
  });

  it("keeps every row for a blank query", () => {
    expect(filterCheckRows(rows, "   ")).toBe(rows);
  });
});
