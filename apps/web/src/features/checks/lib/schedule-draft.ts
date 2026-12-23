import {
  CHECK_APPLIES_TO,
  CHECK_SCHEDULE_ALL_WEEKDAYS,
  scheduledTimeSchema,
  sortScheduledTimes,
  sortWeekdays,
  type CheckAppliesTo,
  type ScheduleFieldsInput,
  type CheckScheduleWeekday,
} from "@haccp/shared";
import { NO_WINDOW, windowOf } from "./completion-window";
import type { TargetSelection } from "./schedule-fields";

export type ScheduleDraft = {
  targets: TargetSelection[];
  weekdays: CheckScheduleWeekday[];
  /** One per time input, in the order added; "" while an input is still blank. */
  times: string[];
  /** Minutes from each time; stored on the check, but meaningless without its schedule. */
  reminders: number[];
  windowOn: boolean;
  /** Null until picked: turning the window on asks for both choices. */
  opensBefore: number | null;
  /** "never" has no deadline; null until picked. */
  dueAfter: number | "never" | null;
};

export function emptyDraft(): ScheduleDraft {
  return {
    targets: [],
    weekdays: [...CHECK_SCHEDULE_ALL_WEEKDAYS],
    times: [],
    reminders: [],
    windowOn: false,
    opensBefore: null,
    dueAfter: null,
  };
}

/** Opens a schedule, saved or still in the check's draft, for editing. */
export function draftFromSchedule(
  schedule: ScheduleFieldsInput,
): ScheduleDraft {
  const window = windowOf(schedule);

  return {
    targets: schedule.targets.map(({ targetId }) => ({ targetId })),
    weekdays: sortWeekdays(schedule.weekdays),
    times: sortScheduledTimes([...schedule.scheduledTimes]),
    reminders: [],
    windowOn: window !== null,
    opensBefore: window?.opensBefore ?? null,
    dueAfter: window ? (window.dueAfter ?? "never") : null,
  };
}

/** Time inputs still blank and times entered twice are left out of what saves. */
export function draftTimes(draft: ScheduleDraft): string[] {
  const times = draft.times.filter(
    (time) => scheduledTimeSchema.safeParse(time).success,
  );
  return sortScheduledTimes([...new Set(times)]);
}

/** Both window choices, or null while either is still to pick. */
export function draftWindow(
  draft: ScheduleDraft,
): { opensBefore: number; dueAfter: number | null } | null {
  if (draft.opensBefore === null || draft.dueAfter === null) return null;
  return {
    opensBefore: draft.opensBefore,
    dueAfter: draft.dueAfter === "never" ? null : draft.dueAfter,
  };
}

/** A window still missing a choice never saves; planIssues blocks it first. */
export function draftWindowFields(draft: ScheduleDraft): {
  completionOpensBeforeMinutes: number;
  completionDueAfterMinutes: number | null;
} {
  const window = draft.windowOn ? draftWindow(draft) : null;
  return window
    ? {
        completionOpensBeforeMinutes: window.opensBefore,
        completionDueAfterMinutes: window.dueAfter,
      }
    : { ...NO_WINDOW };
}

/** A whole-location check keeps no items, whatever was picked before it changed. */
export function scheduleFieldsOf(
  draft: ScheduleDraft,
  appliesTo: CheckAppliesTo | null,
): ScheduleFieldsInput {
  return {
    weekdays: sortWeekdays(draft.weekdays),
    scheduledTimes: draftTimes(draft),
    targets: appliesTo === CHECK_APPLIES_TO.LOCATION ? [] : draft.targets,
    ...draftWindowFields(draft),
  };
}
