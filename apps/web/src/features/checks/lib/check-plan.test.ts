import type { CheckScheduleResponse } from "@haccp/shared";
import { describe, expect, it } from "vitest";
import {
  emptyDraft,
  type ScheduleDraft,
} from "@/features/checks/lib/schedule-draft";
import {
  hasPlanIssues,
  loadPlan,
  editorLocation,
  locationSwitchOutcome,
  stoppingScheduleCount,
  planIssues,
  planReminders,
  planSchedules,
  samePlan,
  saveConfirmation,
  shownLocationName,
  stopsSchedules,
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
  overrides: Partial<CheckScheduleResponse> = {},
): CheckScheduleResponse {
  return {
    id: S1,
    locationId: "00000000-0000-4000-8000-000000000002",
    checkId: "00000000-0000-4000-8000-000000000003",
    checkName: "Fridge check",
    checkCategory: "temperature",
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
    const state = loadPlan(false, [], []);
    expect(state.draft).toEqual({ when: "", draft: emptyDraft() });
    expect(state).toMatchObject({ scheduleId: null, base: [], extraCount: 0 });
    expect(state.draft).toBe(state.saved);
  });

  it("is when-needed for an on-demand form, whatever the schedules", () => {
    expect(loadPlan(true, [], []).draft.when).toBe("on_demand");

    const state = loadPlan(true, [makeSchedule({ id: S1 })], []);
    expect(state.draft.when).toBe("on_demand");
    expect(state.scheduleId).toBe(S1);
    expect(state.base).toEqual([
      { id: S1, updatedAt: "2026-01-02T00:00:00.000Z" },
    ]);
  });

  it("loads the one schedule's items, days, times and window", () => {
    const state = loadPlan(
      false,
      [
        makeSchedule({
          id: S1,
          weekdays: ["monday"],
          scheduledTimes: ["16:00", "08:00"],
          targets: [{ targetId: T1, targetName: "Fridge" }],
          completionOpensBeforeMinutes: 30,
          completionDueAfterMinutes: 60,
        }),
      ],
      [],
    );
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
    const state = loadPlan(false, [later, earlier], []);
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

describe("samePlan", () => {
  it("notices a change of when, items or times", () => {
    const { saved } = loadPlan(false, [], []);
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
  const scheduled = (patch: Partial<ScheduleDraft> = {}): CheckPlan => ({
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
    patch: Partial<ScheduleDraft> = {},
  ): PlanState => {
    const base = loadPlan(
      false,
      [
        makeSchedule({
          id: S1,
          targets: [
            { targetId: T1, targetName: "Fridge" },
            { targetId: T2, targetName: "Gone" },
          ],
        }),
      ],
      [],
    );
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
      ...loadPlan(false, [], []),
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

describe("reminders", () => {
  const stored = [{ offsetMinutes: -10 }, { offsetMinutes: 30 }];
  const loaded = () => loadPlan(false, [makeSchedule()], stored);
  const withDraft = (state: PlanState, draft: CheckPlan): PlanState => ({
    ...state,
    draft,
  });

  it("loads a check's reminders and sends them back unchanged", () => {
    const state = loaded();
    expect(state.draft.draft.reminders).toEqual([-10, 30]);
    expect(planReminders(state)).toEqual(stored);
    expect(samePlan(state.draft, state.saved)).toBe(true);
  });

  it("counts a changed reminder as an unsaved change", () => {
    const { draft, saved } = loaded();
    const changed = { ...draft, draft: { ...draft.draft, reminders: [-10] } };
    expect(samePlan(changed, saved)).toBe(false);
  });

  it("keeps them while the check is switched to Anytime and back, but saves none on Anytime", () => {
    const state = loaded();
    const anytime = withDraft(state, { ...state.draft, when: "on_demand" });
    expect(planReminders(anytime)).toEqual([]);
    const back = withDraft(state, { ...anytime.draft, when: "scheduled" });
    expect(planReminders(back)).toEqual(stored);
  });

  it("drops them with the schedule", () => {
    expect(withoutSchedule(loaded()).draft.reminders).toEqual([]);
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
    expect(withoutSchedule(picked(loadPlan(false, [], [])))).toEqual({
      when: "",
      draft: emptyDraft(),
    });
  });

  it("withoutSchedule returns a saved when-needed check to when-needed", () => {
    expect(withoutSchedule(picked(loadPlan(true, [], [])))).toEqual({
      when: "on_demand",
      draft: emptyDraft(),
    });
  });

  it("stops schedules only when a save would newly make it when-needed", () => {
    const saved = loadPlan(false, [], []);
    expect(
      stopsSchedules({
        ...saved,
        draft: { ...saved.draft, when: "on_demand" },
      }),
    ).toBe(true);
    expect(stopsSchedules(loadPlan(true, [], []))).toBe(false);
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

describe("locationSwitchOutcome", () => {
  it("stays while the active location is the one the check was opened at", () => {
    expect(
      locationSwitchOutcome({ openedAt: "a", active: "a", dirty: true }),
    ).toBe("stay");
  });

  it("leaves at once when nothing is unsaved", () => {
    expect(
      locationSwitchOutcome({ openedAt: "a", active: "b", dirty: false }),
    ).toBe("leave");
  });

  it("asks first when edits would be lost", () => {
    expect(
      locationSwitchOutcome({ openedAt: "a", active: "b", dirty: true }),
    ).toBe("confirm");
  });
});

describe("editorLocation", () => {
  it("is the location the page was rendered for when editing a check", () => {
    expect(
      editorLocation({ creating: false, renderedFor: "a", active: "b" }),
    ).toBe("a");
  });

  it("is the active location for a new check, so a switch before the editor opens counts", () => {
    expect(
      editorLocation({ creating: true, renderedFor: "a", active: "b" }),
    ).toBe("b");
  });

  it("falls back to the active location when the page gave none", () => {
    expect(
      editorLocation({ creating: false, renderedFor: undefined, active: "b" }),
    ).toBe("b");
  });
});

describe("stoppingScheduleCount", () => {
  it("counts every schedule the check was opened with when it newly becomes when-needed", () => {
    const saved = loadPlan(
      false,
      [makeSchedule({ id: S1 }), makeSchedule({ id: S2 })],
      [],
    );

    expect(
      stoppingScheduleCount({
        ...saved,
        draft: { ...saved.draft, when: "on_demand" },
      }),
    ).toBe(2);
  });

  it("is zero while the check stays scheduled or was already when-needed", () => {
    expect(stoppingScheduleCount(loadPlan(false, [makeSchedule()], []))).toBe(
      0,
    );
    expect(stoppingScheduleCount(loadPlan(true, [], []))).toBe(0);
  });
});
