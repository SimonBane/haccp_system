import {
  FORM_APPLIES_TO,
  type CheckBase,
  type CheckScheduleInput,
  type FormAppliesTo,
  type TaskTemplateResponse,
} from "@haccp/shared";
import {
  draftFromSchedule,
  draftTimes,
  draftWindow,
  emptyDraft,
  scheduleFieldsOf,
  type TaskDraft,
} from "@/features/task-templates/lib/task-draft";

export type CheckWhen = "" | "scheduled" | "on_demand";

/** `draft.targets` is the check's item list at this location. */
export type CheckPlan = { when: CheckWhen; draft: TaskDraft };

export type PlanState = {
  locationId: string;
  saved: CheckPlan;
  draft: CheckPlan;
  /** The schedule a save updates; null adds one. */
  scheduleId: string | null;
  /** Every schedule the draft was opened with, kept or not. */
  base: CheckBase["schedules"];
  /** Schedules beyond the kept one; the next save stops them. */
  extraCount: number;
};

export type PlanIssues = {
  what?: "undecided" | "items";
  when?: "undecided" | "days" | "times";
  /** The completion window is on but a choice is still empty; reported beside days and times. */
  window?: "missing";
};

export function loadPlan(
  locationId: string,
  onDemand: boolean,
  schedules: readonly TaskTemplateResponse[],
): PlanState {
  const [kept] = [...schedules].sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt),
  );
  const plan: CheckPlan = {
    when: onDemand ? "on_demand" : kept ? "scheduled" : "",
    draft: kept
      ? draftFromSchedule({
          weekdays: kept.weekdays,
          scheduledTimes: kept.scheduledTimes,
          targets: kept.targets,
          completionOpensBeforeMinutes: kept.completionOpensBeforeMinutes,
          completionDueAfterMinutes: kept.completionDueAfterMinutes,
        })
      : emptyDraft(),
  };

  return {
    locationId,
    saved: plan,
    draft: plan,
    scheduleId: kept?.id ?? null,
    base: schedules.map(({ id, updatedAt }) => ({ id, updatedAt })),
    extraCount: Math.max(schedules.length - 1, 0),
  };
}

/** A single-location organisation never sees a location named on its checks. */
export function shownLocationName(
  locationCount: number,
  name: string,
): string | null {
  return locationCount > 1 ? name : null;
}

/** `countEverywhere` is the check's schedule count across the organisation. */
export function hasSchedulesElsewhere(
  state: PlanState,
  countEverywhere: number,
): boolean {
  return countEverywhere > state.base.length;
}

export function samePlan(a: CheckPlan, b: CheckPlan): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Unsaved edits belong to their own location and must not follow a switch. */
export function isHeld(state: PlanState, locationId: string): boolean {
  return state.locationId !== locationId && !samePlan(state.draft, state.saved);
}

export function stopsEverywhere(state: PlanState): boolean {
  return state.draft.when === "on_demand" && state.saved.when !== "on_demand";
}

export type SaveConfirmation = "fields" | "stops" | null;

/** A save asks first only when staff would notice: new fields on a saved check, or schedules stopping. */
export function saveConfirmation({
  published,
  fieldsChanged,
  stoppingCount,
}: {
  published: boolean;
  fieldsChanged: boolean;
  stoppingCount: number;
}): SaveConfirmation {
  if (published && fieldsChanged) return "fields";
  if (stoppingCount > 0) return "stops";
  return null;
}

/** Removing a schedule undoes the pick; a saved when-needed check stays so rather than ending everywhere. */
export function withoutSchedule(state: PlanState): CheckPlan {
  return {
    when: state.saved.when === "on_demand" ? "on_demand" : "",
    draft: emptyDraft(),
  };
}

/** Items deleted on the Equipment page are not the check's items any more. */
function liveTargets(
  draft: TaskDraft,
  liveTargetIds: ReadonlySet<string>,
): TaskDraft["targets"] {
  return draft.targets.filter(({ targetId }) => liveTargetIds.has(targetId));
}

export function planIssues(
  plan: CheckPlan,
  appliesTo: FormAppliesTo | "",
  published: boolean,
  liveTargetIds: ReadonlySet<string>,
): PlanIssues {
  const issues: PlanIssues = {};
  const hasItems = liveTargets(plan.draft, liveTargetIds).length > 0;

  if (appliesTo === "") issues.what = "undecided";
  else if (
    plan.when === "scheduled" &&
    appliesTo === FORM_APPLIES_TO.PER_ITEM &&
    !hasItems
  ) {
    issues.what = "items";
  }

  if (plan.when === "") {
    const used = appliesTo === FORM_APPLIES_TO.PER_ITEM && hasItems;
    if (!published || used) issues.when = "undecided";
  } else if (plan.when === "scheduled") {
    if (plan.draft.weekdays.length === 0) issues.when = "days";
    else if (draftTimes(plan.draft).length === 0) issues.when = "times";
    if (plan.draft.windowOn && draftWindow(plan.draft) === null) {
      issues.window = "missing";
    }
  }

  return issues;
}

export function hasPlanIssues(issues: PlanIssues): boolean {
  return (
    issues.what !== undefined ||
    issues.when !== undefined ||
    issues.window !== undefined
  );
}

export function planSchedules(
  state: PlanState,
  appliesTo: FormAppliesTo,
  liveTargetIds: ReadonlySet<string>,
): CheckScheduleInput[] {
  const { when, draft } = state.draft;
  if (when !== "scheduled") return [];

  return [
    {
      ...(state.scheduleId ? { id: state.scheduleId } : {}),
      ...scheduleFieldsOf(
        { ...draft, targets: liveTargets(draft, liveTargetIds) },
        appliesTo,
      ),
    },
  ];
}
