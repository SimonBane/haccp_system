import type { TaskTemplateResponse } from "@haccp/shared";
import { describe, expect, it } from "vitest";
import {
  loadSchedules,
  sameScheduleDrafts,
  scheduleHasIssue,
  toScheduleInput,
} from "./schedule-drafts";

const TARGET_ID = "00000000-0000-4000-8000-0000000000f1";

function makeSchedule(
  overrides: Partial<TaskTemplateResponse> = {},
): TaskTemplateResponse {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    locationId: "00000000-0000-4000-8000-000000000002",
    formId: "00000000-0000-4000-8000-000000000003",
    formName: "Fridge check",
    formCategory: "temperature",
    weekdays: ["monday"],
    scheduledTimes: ["08:00"],
    targets: [{ targetId: TARGET_ID, targetName: "Fridge" }],
    completionOpensBeforeMinutes: 1440,
    completionDueAfterMinutes: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-02T00:00:00.000Z",
    ...overrides,
  };
}

describe("loadSchedules", () => {
  it("starts the draft as saved and keeps what a save checks against", () => {
    const state = loadSchedules("loc", [makeSchedule()]);

    expect(state.draft).toBe(state.saved);
    expect(state.base).toEqual([
      {
        id: "00000000-0000-4000-8000-000000000001",
        updatedAt: "2026-01-02T00:00:00.000Z",
      },
    ]);
    expect(state.draft[0]).toMatchObject({
      key: "00000000-0000-4000-8000-000000000001",
      targets: [{ targetId: TARGET_ID }],
    });
  });
});

describe("toScheduleInput", () => {
  const [draft] = loadSchedules("loc", [makeSchedule()]).draft;

  it("sends a saved schedule with its id and without the draft key", () => {
    expect(toScheduleInput(draft!, "per_item")).toEqual({
      id: "00000000-0000-4000-8000-000000000001",
      weekdays: ["monday"],
      scheduledTimes: ["08:00"],
      targets: [{ targetId: TARGET_ID }],
      completionOpensBeforeMinutes: 1440,
      completionDueAfterMinutes: null,
    });
  });

  it("sends a new schedule without an id", () => {
    expect(
      toScheduleInput({ ...draft!, id: undefined, key: "new" }, "per_item"),
    ).not.toHaveProperty("id");
  });

  it("drops the items once the check is for the whole location", () => {
    expect(toScheduleInput(draft!, "location").targets).toEqual([]);
  });
});

describe("sameScheduleDrafts", () => {
  it("notices an edit, a removal and a reorder", () => {
    const { saved } = loadSchedules("loc", [
      makeSchedule(),
      makeSchedule({ id: "00000000-0000-4000-8000-000000000009" }),
    ]);

    expect(sameScheduleDrafts(saved, [...saved])).toBe(true);
    expect(
      sameScheduleDrafts(saved, [
        { ...saved[0]!, scheduledTimes: ["09:00"] },
        saved[1]!,
      ]),
    ).toBe(false);
    expect(sameScheduleDrafts(saved, saved.slice(1))).toBe(false);
    expect(sameScheduleDrafts(saved, [...saved].reverse())).toBe(false);
  });
});

describe("scheduleHasIssue", () => {
  const [draft] = loadSchedules("loc", [makeSchedule({ targets: [] })]).draft;

  it("needs items once the check is per item", () => {
    expect(scheduleHasIssue(draft!, "per_item")).toBe(true);
    expect(scheduleHasIssue(draft!, "location")).toBe(false);
  });

  it("needs days and times", () => {
    expect(
      scheduleHasIssue({ ...draft!, scheduledTimes: [] }, "location"),
    ).toBe(true);
    expect(scheduleHasIssue({ ...draft!, weekdays: [] }, "location")).toBe(
      true,
    );
  });
});
