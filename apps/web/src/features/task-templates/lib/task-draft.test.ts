import type { ScheduleFieldsInput } from "@haccp/shared";
import { describe, expect, it } from "vitest";
import {
  builderSections,
  draftFromSchedule,
  draftTimes,
  draftWindowFields,
  emptyDraft,
  missingSteps,
  scheduleFieldsOf,
} from "./task-draft";

const TARGET_ID = "00000000-0000-4000-8000-0000000000f1";

function makeSchedule(
  overrides: Partial<ScheduleFieldsInput> = {},
): ScheduleFieldsInput {
  return {
    weekdays: ["wednesday", "monday"],
    scheduledTimes: ["13:00", "11:00", "15:00"],
    targets: [{ targetId: TARGET_ID }],
    completionOpensBeforeMinutes: 15,
    completionDueAfterMinutes: 30,
    ...overrides,
  };
}

describe("emptyDraft", () => {
  it("starts every day with no times and no window", () => {
    const draft = emptyDraft();
    expect(draft.weekdays).toHaveLength(7);
    expect(draftTimes(draft)).toEqual([]);
    expect(draftWindowFields(draft)).toEqual({
      completionOpensBeforeMinutes: 1440,
      completionDueAfterMinutes: null,
    });
  });
});

describe("draftFromSchedule", () => {
  it("reopens the times in order and keeps the window", () => {
    const draft = draftFromSchedule(makeSchedule());
    expect(draftTimes(draft)).toEqual(["11:00", "13:00", "15:00"]);
    expect(draft.weekdays).toEqual(["monday", "wednesday"]);
    expect(draftWindowFields(draft)).toEqual({
      completionOpensBeforeMinutes: 15,
      completionDueAfterMinutes: 30,
    });
  });

  it("reads an always-available task as no window", () => {
    const draft = draftFromSchedule(
      makeSchedule({
        scheduledTimes: ["08:00", "09:30"],
        completionOpensBeforeMinutes: 1440,
        completionDueAfterMinutes: null,
      }),
    );
    expect(draft.times).toEqual(["08:00", "09:30"]);
    expect(draft.windowOn).toBe(false);
  });
});

describe("scheduleFieldsOf", () => {
  it("writes the draft back as a schedule, times in order", () => {
    expect(
      scheduleFieldsOf(draftFromSchedule(makeSchedule()), "per_item"),
    ).toEqual({
      weekdays: ["monday", "wednesday"],
      scheduledTimes: ["11:00", "13:00", "15:00"],
      targets: [{ targetId: TARGET_ID }],
      completionOpensBeforeMinutes: 15,
      completionDueAfterMinutes: 30,
    });
  });

  it("drops the items once the check is for the whole location", () => {
    expect(
      scheduleFieldsOf(draftFromSchedule(makeSchedule()), "location").targets,
    ).toEqual([]);
  });
});

describe("builderSections", () => {
  it("skips the targets step for a form that checks nothing specific", () => {
    expect(builderSections("location")).toEqual(["when", "window"]);
  });

  it("keeps it for a per-item form", () => {
    expect(builderSections("per_item")).toEqual(["targets", "when", "window"]);
  });
});

describe("missingSteps", () => {
  it("lists every blocker of a fresh draft", () => {
    expect(missingSteps(emptyDraft(), "per_item", new Set())).toEqual([
      "targets",
      "times",
    ]);
  });

  it("needs a selected target that still exists", () => {
    const draft = { ...draftFromSchedule(makeSchedule()) };
    expect(missingSteps(draft, "per_item", new Set([TARGET_ID]))).toEqual([]);
    expect(missingSteps(draft, "per_item", new Set())).toEqual(["targets"]);
  });

  it("does not ask for targets on a whole-location form", () => {
    const draft = { ...draftFromSchedule(makeSchedule({ targets: [] })) };
    expect(missingSteps(draft, "location", new Set())).toEqual([]);
  });

  it("flags a task with no times", () => {
    const draft = { ...draftFromSchedule(makeSchedule()), times: [] };
    expect(missingSteps(draft, "per_item", new Set([TARGET_ID]))).toEqual([
      "times",
    ]);
  });
});
