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
