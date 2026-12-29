import type { TodayOnDemandCheck, TodayOnDemandItem } from "@haccp/shared";
import { describe, expect, it } from "vitest";
import { wasTyped } from "./entry-draft";
import { draftFits, type LogDraft } from "./log-entry";

const WEIGHT = { type: "measurement", sign: 1, digits: "24" } as const;
const DRAFT: LogDraft = {
  checkVersionId: "v1",
  values: { weight: WEIGHT },
  answerIds: [],
  note: "",
};
const ITEM: TodayOnDemandItem = {
  targetId: "scale",
  targetName: "Scale",
  limits: {},
};

function form(overrides: Partial<TodayOnDemandCheck> = {}): TodayOnDemandCheck {
  return {
    checkId: "check",
    checkVersionId: "v1",
    name: "Deliveries",
    appliesTo: "location",
    resolvedLimits: {},
    ...overrides,
  };
}

describe("draftFits", () => {
  it("keeps answers while the form and item are the same", () => {
    expect(draftFits(DRAFT, form(), null)).toBe(true);
    expect(draftFits(DRAFT, form({ appliesTo: "per_item" }), ITEM)).toBe(true);
  });

  it("drops them once the form is changed or removed", () => {
    expect(draftFits(DRAFT, form({ checkVersionId: "v2" }), null)).toBe(false);
    expect(draftFits(DRAFT, null, null)).toBe(false);
  });

  it("drops them once the item is removed", () => {
    expect(draftFits(DRAFT, form({ appliesTo: "per_item" }), null)).toBe(false);
  });

  it("drops them once the check applies to something else", () => {
    expect(draftFits(DRAFT, form({ appliesTo: "location" }), ITEM)).toBe(false);
  });
});

describe("wasTyped", () => {
  it("tells typed answers from ones typed and erased again", () => {
    expect(wasTyped({ ...DRAFT, base: null })).toBe(true);
    expect(
      wasTyped({
        ...DRAFT,
        values: { weight: { ...WEIGHT, digits: "" } },
        base: null,
      }),
    ).toBe(false);
  });
});
