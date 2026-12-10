import {
  FORM_APPLIES_TO,
  TASK_TEMPLATE_ALL_WEEKDAYS,
  sortScheduledTimes,
  sortWeekdays,
  type FormAppliesTo,
  type ScheduleFieldsInput,
  type TaskTemplateWeekday,
} from "@haccp/shared";
import { DEFAULT_WINDOW, NO_WINDOW, windowOf } from "./completion-window";
import type { TargetSelection } from "./form-helpers";

export type TaskDraft = {
  targets: TargetSelection[];
  weekdays: TaskTemplateWeekday[];
  times: string[];
  windowOn: boolean;
  opensBefore: number;
  dueAfter: number | null;
};

export function emptyDraft(): TaskDraft {
  return {
    targets: [],
    weekdays: [...TASK_TEMPLATE_ALL_WEEKDAYS],
    times: [],
    windowOn: false,
    opensBefore: DEFAULT_WINDOW.opensBefore,
    dueAfter: DEFAULT_WINDOW.dueAfter,
  };
}

/** Opens a schedule, saved or still in the check's draft, for editing. */
export function draftFromSchedule(schedule: ScheduleFieldsInput): TaskDraft {
  const window = windowOf(schedule);

  return {
    targets: schedule.targets.map(({ targetId }) => ({ targetId })),
    weekdays: sortWeekdays(schedule.weekdays),
    times: sortScheduledTimes([...schedule.scheduledTimes]),
    windowOn: window !== null,
    opensBefore: window?.opensBefore ?? DEFAULT_WINDOW.opensBefore,
    dueAfter: window ? window.dueAfter : DEFAULT_WINDOW.dueAfter,
  };
}

export function draftTimes(draft: TaskDraft): string[] {
  return sortScheduledTimes([...draft.times]);
}

export function draftWindow(
  draft: TaskDraft,
): { opensBefore: number; dueAfter: number | null } | null {
  return draft.windowOn
    ? { opensBefore: draft.opensBefore, dueAfter: draft.dueAfter }
    : null;
}

export function draftWindowFields(draft: TaskDraft): {
  completionOpensBeforeMinutes: number;
  completionDueAfterMinutes: number | null;
} {
  return draft.windowOn
    ? {
        completionOpensBeforeMinutes: draft.opensBefore,
        completionDueAfterMinutes: draft.dueAfter,
      }
    : { ...NO_WINDOW };
}

/** A whole-location check keeps no items, whatever was picked before it changed. */
export function scheduleFieldsOf(
  draft: TaskDraft,
  appliesTo: FormAppliesTo | null,
): ScheduleFieldsInput {
  return {
    weekdays: sortWeekdays(draft.weekdays),
    scheduledTimes: draftTimes(draft),
    targets: appliesTo === FORM_APPLIES_TO.LOCATION ? [] : draft.targets,
    ...draftWindowFields(draft),
  };
}

export type MissingStep = "targets" | "days" | "times";

export type BuilderSection = "targets" | "when" | "window";

const ALL_SECTIONS: BuilderSection[] = ["targets", "when", "window"];

/** The schedule's steps; a form that checks nothing specific skips "targets". */
export function builderSections(
  appliesTo: FormAppliesTo | null,
): BuilderSection[] {
  return appliesTo === FORM_APPLIES_TO.LOCATION
    ? ALL_SECTIONS.filter((section) => section !== "targets")
    : ALL_SECTIONS;
}

export const SECTION_OF: Record<MissingStep, BuilderSection> = {
  targets: "targets",
  days: "when",
  times: "when",
};

/** What still blocks saving, in the order the sections appear. */
export function missingSteps(
  draft: TaskDraft,
  appliesTo: FormAppliesTo | null,
  eligibleTargetIds: ReadonlySet<string>,
): MissingStep[] {
  const missing: MissingStep[] = [];
  if (
    appliesTo &&
    builderSections(appliesTo).includes("targets") &&
    !draft.targets.some((selection) =>
      eligibleTargetIds.has(selection.targetId),
    )
  ) {
    missing.push("targets");
  }
  if (draft.weekdays.length === 0) missing.push("days");
  if (draftTimes(draft).length === 0) missing.push("times");
  return missing;
}
