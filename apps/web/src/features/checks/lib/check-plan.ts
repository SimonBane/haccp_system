import {
  CHECK_APPLIES_TO,
  type CheckBase,
  type CheckScheduleInput,
  type CheckAppliesTo,
  type CheckScheduleResponse,
  type ReminderInput,
  type ReminderResponse,
  scheduleTargetsIssue,
} from "@haccp/shared";
import {
  draftFromSchedule,
  draftTimes,
  draftWindow,
  emptyDraft,
  scheduleFieldsOf,
  type ScheduleDraft,
} from "@/features/checks/lib/schedule-draft";

export type CheckWhen = "" | "scheduled" | "on_demand";

/** `draft.targets` is the check's item list at this location. */
export type CheckPlan = { when: CheckWhen; draft: ScheduleDraft };

export type PlanState = {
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
  onDemand: boolean,
  schedules: readonly CheckScheduleResponse[],
  reminders: readonly ReminderResponse[],
): PlanState {
  const [kept] = [...schedules].sort((a, b) =>
    a.createdAt.localeCompare(b.createdAt),
  );
  const plan: CheckPlan = {
    when: onDemand ? "on_demand" : kept ? "scheduled" : "",
    draft: kept
      ? {
          ...draftFromSchedule({
            weekdays: kept.weekdays,
            scheduledTimes: kept.scheduledTimes,
            targets: kept.targets,
            completionOpensBeforeMinutes: kept.completionOpensBeforeMinutes,
            completionDueAfterMinutes: kept.completionDueAfterMinutes,
          }),
          reminders: reminders.map(({ offsetMinutes }) => offsetMinutes),
        }
      : emptyDraft(),
  };

  return {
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

export function samePlan(a: CheckPlan, b: CheckPlan): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export type LocationSwitchOutcome = "stay" | "leave" | "confirm";

/** A check exists at one location, so switching away leaves its editor; unsaved edits ask first. */
export function locationSwitchOutcome({
  openedAt,
  active,
  dirty,
}: {
  openedAt: string;
  active: string;
  dirty: boolean;
}): LocationSwitchOutcome {
  if (active === openedAt) return "stay";
  return dirty ? "confirm" : "leave";
}

/** A new check is made where the admin is now; an existing one stays at the location its page was rendered for. */
export function editorLocation({
  creating,
  renderedFor,
  active,
}: {
  creating: boolean;
  renderedFor: string | undefined;
  active: string;
}): string {
  return creating ? active : (renderedFor ?? active);
}

/** Every schedule of a check is at its one location, so the draft's base is the full count. */
export function stoppingScheduleCount(state: PlanState): number {
  return stopsSchedules(state) ? state.base.length : 0;
}

export function stopsSchedules(state: PlanState): boolean {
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

/** Removing a schedule undoes the pick; a saved when-needed check stays when-needed. */
export function withoutSchedule(state: PlanState): CheckPlan {
  return {
    when: state.saved.when === "on_demand" ? "on_demand" : "",
    draft: emptyDraft(),
  };
}

/** Items deleted on the Equipment page are not the check's items any more. */
function liveTargets(
  draft: ScheduleDraft,
  liveTargetIds: ReadonlySet<string>,
): ScheduleDraft["targets"] {
  return draft.targets.filter(({ targetId }) => liveTargetIds.has(targetId));
}

export function planIssues(
  plan: CheckPlan,
  appliesTo: CheckAppliesTo | "",
  published: boolean,
  liveTargetIds: ReadonlySet<string>,
): PlanIssues {
  const issues: PlanIssues = {};
  const itemCount = liveTargets(plan.draft, liveTargetIds).length;
  const hasItems = itemCount > 0;

  if (appliesTo === "") issues.what = "undecided";
  else if (
    plan.when === "scheduled" &&
    scheduleTargetsIssue(appliesTo, itemCount) === "targets_required"
  ) {
    issues.what = "items";
  }

  if (plan.when === "") {
    const used = appliesTo === CHECK_APPLIES_TO.PER_ITEM && hasItems;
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

export function planReminders(state: PlanState): ReminderInput[] {
  const { when, draft } = state.draft;
  if (when !== "scheduled") return [];
  return draft.reminders.map((offsetMinutes) => ({ offsetMinutes }));
}

export function planSchedules(
  state: PlanState,
  appliesTo: CheckAppliesTo,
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
