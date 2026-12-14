import type { TaskTemplateResponse } from "@haccp/shared";
import { describe, expect, it } from "vitest";
import {
  emptyDraft,
  type TaskDraft,
} from "@/features/task-templates/lib/task-draft";
import {
  hasPlanIssues,
  hasSchedulesElsewhere,
  isHeld,
  loadPlan,
  planIssues,
  planSchedules,
  samePlan,
  saveConfirmation,
  shownLocationName,
  stopsEverywhere,
  withoutSchedule,
  type CheckPlan,
  type CheckWhen,
  type PlanState,
} from "./check-plan";

const S1 = "00000000-0000-4000-8000-000000000001";
const S2 = "00000000-0000-4000-8000-000000000009";
const T1 = "00000000-0000-4000-8000-0000000000f1";
const T2 = "00000000-0000-4000-8000-0000000000f2";

function makeSchedule(
  overrides: Partial<TaskTemplateResponse> = {},
): TaskTemplateResponse {
  return {
    id: S1,
    locationId: "00000000-0000-4000-8000-000000000002",
    formId: "00000000-0000-4000-8000-000000000003",
    formName: "Fridge check",
    formCategory: "temperature",
    weekdays: ["monday"],
    scheduledTimes: ["08:00"],
    targets: [{ targetId: T1, targetName: "Fridge" }],
    completionOpensBeforeMinutes: 1440,
    completionDueAfterMinutes: null,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-02T00:00:00.000Z",
    ...overrides,
  };
}

describe("loadPlan", () => {
  it("is undecided with no schedule and not on demand", () => {
    const state = loadPlan("loc", false, []);
    expect(state.draft).toEqual({ when: "", draft: emptyDraft() });
    expect(state).toMatchObject({ scheduleId: null, base: [], extraCount: 0 });
    expect(state.draft).toBe(state.saved);
  });

  it("is when-needed for an on-demand form, whatever the schedules", () => {
    expect(loadPlan("loc", true, []).draft.when).toBe("on_demand");

    const state = loadPlan("loc", true, [makeSchedule({ id: S1 })]);
    expect(state.draft.when).toBe("on_demand");
    expect(state.scheduleId).toBe(S1);
    expect(state.base).toEqual([
      { id: S1, updatedAt: "2026-01-02T00:00:00.000Z" },
    ]);
  });

  it("loads the one schedule's items, days, times and window", () => {
    const state = loadPlan("loc", false, [
      makeSchedule({
        id: S1,
        weekdays: ["monday"],
        scheduledTimes: ["16:00", "08:00"],
        targets: [{ targetId: T1, targetName: "Fridge" }],
        completionOpensBeforeMinutes: 30,
        completionDueAfterMinutes: 60,
      }),
    ]);
    expect(state.draft.when).toBe("scheduled");
    expect(state.draft.draft).toMatchObject({
      targets: [{ targetId: T1 }],
      weekdays: ["monday"],
      times: ["08:00", "16:00"],
      windowOn: true,
      opensBefore: 30,
      dueAfter: 60,
    });
    expect(state.scheduleId).toBe(S1);
  });

  it("keeps the earliest of several, and still bases the save on all of them", () => {
    const later = makeSchedule({
      id: S2,
      createdAt: "2026-02-01T00:00:00.000Z",
    });
    const earlier = makeSchedule({
      id: S1,
      createdAt: "2026-01-01T00:00:00.000Z",
    });
    const state = loadPlan("loc", false, [later, earlier]);
    expect(state.scheduleId).toBe(S1);
    expect(state.extraCount).toBe(1);
    expect(state.base.map(({ id }) => id).sort()).toEqual([S1, S2]);
  });
});

describe("shownLocationName", () => {
  it("names no location for an organisation with one", () => {
    expect(shownLocationName(1, "Main site")).toBeNull();
  });

  it("names the active location once there are several", () => {
    expect(shownLocationName(2, "Main site")).toBe("Main site");
  });
});

describe("hasSchedulesElsewhere", () => {
  it("is false when every schedule of the check is at this location", () => {
    const state = loadPlan("loc-1", false, [makeSchedule()]);
    expect(hasSchedulesElsewhere(state, 1)).toBe(false);
  });

  it("is true when the organisation holds more schedules than this location", () => {
    const state = loadPlan("loc-1", false, [makeSchedule()]);
    expect(hasSchedulesElsewhere(state, 3)).toBe(true);
  });

  it("is true for a check scheduled only at other locations", () => {
    const state = loadPlan("loc-1", false, []);
    expect(hasSchedulesElsewhere(state, 1)).toBe(true);
  });
});

describe("samePlan", () => {
  it("notices a change of when, items or times", () => {
    const { saved } = loadPlan("loc", false, []);
    expect(samePlan(saved, { ...saved })).toBe(true);
    expect(samePlan(saved, { ...saved, when: "scheduled" })).toBe(false);
    expect(
      samePlan(saved, {
        ...saved,
        draft: { ...saved.draft, times: ["08:00"] },
      }),
    ).toBe(false);
    expect(
      samePlan(saved, {
        ...saved,
        draft: { ...saved.draft, targets: [{ targetId: T1 }] },
      }),
    ).toBe(false);
  });
});

describe("planIssues", () => {
  const live = new Set([T1]);
  const scheduled = (patch: Partial<TaskDraft> = {}): CheckPlan => ({
    when: "scheduled",
    draft: {
      ...emptyDraft(),
      times: ["08:00"],
      targets: [{ targetId: T1 }],
      ...patch,
    },
  });

  it("always needs a kind", () => {
    expect(planIssues(scheduled(), "", true, live).what).toBe("undecided");
  });

  it("needs a 'when' on a first publish, not on a published check left unused here", () => {
    const undecided: CheckPlan = { when: "", draft: emptyDraft() };
    expect(planIssues(undecided, "location", false, live).when).toBe(
      "undecided",
    );
    expect(planIssues(undecided, "per_item", true, live)).toEqual({});
  });

  it("needs a 'when' once a published per-item check has items here", () => {
    const withItems: CheckPlan = {
      when: "",
      draft: { ...emptyDraft(), targets: [{ targetId: T1 }] },
    };
    expect(planIssues(withItems, "per_item", true, live).when).toBe(
      "undecided",
    );
    expect(planIssues(withItems, "location", true, live)).toEqual({});
  });

  it("does not count an item deleted elsewhere as items here", () => {
    const gone: CheckPlan = {
      when: "",
      draft: { ...emptyDraft(), targets: [{ targetId: T2 }] },
    };
    expect(planIssues(gone, "per_item", true, live)).toEqual({});
  });

  it("needs days and times on a schedule", () => {
    expect(
      planIssues(scheduled({ weekdays: [] }), "location", true, live).when,
    ).toBe("days");
    expect(
      planIssues(scheduled({ times: [] }), "location", true, live).when,
    ).toBe("times");
    expect(
      planIssues(scheduled({ weekdays: [], times: [] }), "location", true, live)
        .when,
    ).toBe("days");
  });

  it("needs both window choices once the window is on", () => {
    expect(
      planIssues(scheduled({ windowOn: true }), "location", true, live).window,
    ).toBe("missing");
    expect(
      planIssues(
        scheduled({ windowOn: true, opensBefore: 0 }),
        "location",
        true,
        live,
      ).window,
    ).toBe("missing");
    // Reported alongside missing times, so both show at once.
    expect(
      planIssues(
        scheduled({ windowOn: true, times: [] }),
        "location",
        true,
        live,
      ),
    ).toEqual({ when: "times", window: "missing" });
    expect(hasPlanIssues({ window: "missing" })).toBe(true);
    expect(
      planIssues(
        scheduled({ windowOn: true, opensBefore: 0, dueAfter: "never" }),
        "location",
        true,
        live,
      ),
    ).toEqual({});
    expect(
      planIssues(scheduled({ windowOn: false }), "location", true, live),
    ).toEqual({});
  });

  it("needs a live item on a scheduled per-item check", () => {
    expect(
      planIssues(scheduled({ targets: [] }), "per_item", true, live).what,
    ).toBe("items");
    expect(
      planIssues(
        scheduled({ targets: [{ targetId: T2 }] }),
        "per_item",
        true,
        live,
      ).what,
    ).toBe("items");
    expect(
      planIssues(scheduled({ targets: [] }), "location", true, live),
    ).toEqual({});
  });

  it("asks nothing more of a when-needed check", () => {
    expect(
      planIssues(
        { when: "on_demand", draft: emptyDraft() },
        "per_item",
        false,
        live,
      ),
    ).toEqual({});
  });

  it("reports whether anything blocks", () => {
    expect(hasPlanIssues({})).toBe(false);
    expect(hasPlanIssues({ when: "times" })).toBe(true);
    expect(hasPlanIssues({ what: "items" })).toBe(true);
  });
});

describe("planSchedules", () => {
  const live = new Set([T1]);
  const state = (
    when: CheckWhen,
    patch: Partial<TaskDraft> = {},
  ): PlanState => {
    const base = loadPlan("loc", false, [
      makeSchedule({
        id: S1,
        targets: [
          { targetId: T1, targetName: "Fridge" },
          { targetId: T2, targetName: "Gone" },
        ],
      }),
    ]);
    return {
      ...base,
      draft: { when, draft: { ...base.draft.draft, ...patch } },
    };
  };

  it("sends the kept schedule with its id and only live items", () => {
    expect(planSchedules(state("scheduled"), "per_item", live)).toEqual([
      expect.objectContaining({ id: S1, targets: [{ targetId: T1 }] }),
    ]);
  });

  it("sends no targets for a whole-location check, and keeps them in the draft", () => {
    const whole = state("scheduled");
    expect(planSchedules(whole, "location", live)[0].targets).toEqual([]);
    expect(whole.draft.draft.targets).toHaveLength(2);
  });

  it("sends a new schedule without an id", () => {
    const fresh: PlanState = {
      ...loadPlan("loc", false, []),
      draft: {
        when: "scheduled",
        draft: { ...emptyDraft(), times: ["08:00"] },
      },
    };
    expect(planSchedules(fresh, "location", live)[0]).not.toHaveProperty("id");
  });

  it("sends nothing when undecided or when needed", () => {
    expect(planSchedules(state(""), "per_item", live)).toEqual([]);
    expect(planSchedules(state("on_demand"), "per_item", live)).toEqual([]);
  });
});

describe("draft state", () => {
  const picked = (state: PlanState): PlanState => ({
    ...state,
    draft: {
      when: "scheduled",
      draft: {
        ...emptyDraft(),
        times: ["08:00"],
        targets: [{ targetId: T1 }],
      },
    },
  });

  it("withoutSchedule clears the schedule and the items", () => {
    expect(withoutSchedule(picked(loadPlan("a", false, [])))).toEqual({
      when: "",
      draft: emptyDraft(),
    });
  });

  it("withoutSchedule returns a saved when-needed check to when-needed", () => {
    expect(withoutSchedule(picked(loadPlan("a", true, [])))).toEqual({
      when: "on_demand",
      draft: emptyDraft(),
    });
  });

  it("is held only for another location with unsaved changes", () => {
    const clean = loadPlan("a", false, []);
    const dirty = {
      ...clean,
      draft: { ...clean.draft, when: "scheduled" as const },
    };
    expect(isHeld(clean, "b")).toBe(false);
    expect(isHeld(dirty, "a")).toBe(false);
    expect(isHeld(dirty, "b")).toBe(true);
  });

  it("stops schedules everywhere only when a save would newly make it when-needed", () => {
    const saved = loadPlan("a", false, []);
    expect(
      stopsEverywhere({
        ...saved,
        draft: { ...saved.draft, when: "on_demand" },
      }),
    ).toBe(true);
    expect(stopsEverywhere(loadPlan("a", true, []))).toBe(false);
  });
});

describe("saveConfirmation", () => {
  it("saves a new check without asking", () => {
    expect(
      saveConfirmation({
        published: false,
        fieldsChanged: true,
        stoppingCount: 0,
      }),
    ).toBeNull();
  });

  it("asks before changing the fields staff already fill in", () => {
    expect(
      saveConfirmation({
        published: true,
        fieldsChanged: true,
        stoppingCount: 0,
      }),
    ).toBe("fields");
    // The fields question carries the stopping schedules too, so one dialog is enough.
    expect(
      saveConfirmation({
        published: true,
        fieldsChanged: true,
        stoppingCount: 2,
      }),
    ).toBe("fields");
  });

  it("asks before stopping schedules when the fields stay", () => {
    expect(
      saveConfirmation({
        published: true,
        fieldsChanged: false,
        stoppingCount: 1,
      }),
    ).toBe("stops");
  });

  it("saves a schedule-only edit without asking", () => {
    expect(
      saveConfirmation({
        published: true,
        fieldsChanged: false,
        stoppingCount: 0,
      }),
    ).toBeNull();
  });
});
