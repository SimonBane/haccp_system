import { describe, expect, it } from "vitest";
import { withTargetLabel } from "./target-label.js";

const AREA_ID = "00000000-0000-4000-8000-0000000000r1";
const TARGET_ID = "00000000-0000-4000-8000-0000000000a1";

function row(overrides: {
  targetName: string;
  targetKind: string;
  parentId?: string | null;
  parentName?: string | null;
}) {
  return {
    targetId: TARGET_ID,
    parentId: null,
    parentName: null,
    ...overrides,
  };
}

describe("withTargetLabel", () => {
  it("keeps a component's own name, labels it with its area and names that area as its room", () => {
    expect(
      withTargetLabel(
        row({
          targetName: "Walls",
          targetKind: "component",
          parentId: AREA_ID,
          parentName: "Kitchen 2",
        }),
      ),
    ).toEqual({
      targetId: TARGET_ID,
      targetName: "Walls",
      targetLabel: "Kitchen 2 › Walls",
      targetAreaId: AREA_ID,
      targetAreaName: "Kitchen 2",
    });
  });

  it("keeps equipment's own name but still records the room it stands in", () => {
    expect(
      withTargetLabel(
        row({
          targetName: "Fridge",
          targetKind: "equipment",
          parentId: AREA_ID,
          parentName: "Kitchen 2",
        }),
      ),
    ).toMatchObject({
      targetName: "Fridge",
      targetLabel: "Fridge",
      targetAreaId: AREA_ID,
      targetAreaName: "Kitchen 2",
    });
  });

  it("treats an area as its own room, even nested in a larger one", () => {
    expect(
      withTargetLabel(
        row({
          targetName: "Cold store",
          targetKind: "area",
          parentId: AREA_ID,
          parentName: "Warehouse",
        }),
      ),
    ).toMatchObject({
      targetName: "Cold store",
      targetAreaId: TARGET_ID,
      targetAreaName: "Cold store",
    });
  });

  it("gives equipment outside any area no room", () => {
    expect(
      withTargetLabel(row({ targetName: "Van", targetKind: "equipment" })),
    ).toMatchObject({ targetAreaId: null, targetAreaName: null });
  });

  it("carries the row's other columns through", () => {
    expect(
      withTargetLabel({
        ...row({ targetName: "Van", targetKind: "equipment" }),
        limits: { temperature: { min: 0, max: 5 } },
      }),
    ).toMatchObject({ limits: { temperature: { min: 0, max: 5 } } });
  });
});
