import { describe, expect, it } from "vitest";
import { applyTargetSelection } from "./schedule-fields";

const FRIDGE_ID = "00000000-0000-4000-8000-0000000000f1";
const FREEZER_ID = "00000000-0000-4000-8000-0000000000f2";

describe("applyTargetSelection", () => {
  it("keeps the picked order", () => {
    expect(applyTargetSelection([FREEZER_ID, FRIDGE_ID])).toEqual([
      { targetId: FREEZER_ID },
      { targetId: FRIDGE_ID },
    ]);
  });
});
