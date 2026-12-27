import {
  deriveTodayCheckStatusFromOccurrence,
  RECORD_RESULT,
  RECORD_STATE,
  startOfLocalDay,
  checkTargetLabel,
  zonedDateString,
  zonedTimeString,
  type CheckVersionSummary,
  type TodayResponse,
  type TodayCheckItem,
  type TodayCheckStatus,
  isAfter,
} from "@haccp/shared";
import { inlineField } from "./inline-check";
import { flatTodayChecks, todayItemKey } from "./today-grouping";

export type TodayCheck = {
  key: string;
  checkItem: TodayCheckItem;
  /** Recomputed from the clock, so a tablet left open does not show a stale state. */
  status: TodayCheckStatus;
  isDone: boolean;
  isDeviation: boolean;
};

/** Org-local "HH:MM" bounds; null on a side the schedule leaves open. */
export type CheckWindow = { opensAt: string | null; dueAt: string | null };

/** Every item one schedule asks for at one time: the row staff see. */
export type TodayGroup = {
  key: string;
  checkScheduleId: string | null;
  title: string;
  scheduledTime: string;
  form: CheckVersionSummary | null;
  checks: TodayCheck[];
  doneCount: number;
  isComplete: boolean;
  hasDeviation: boolean;
  isLate: boolean;
  /** Its window has not opened, so the API would refuse a record. */
  isLocked: boolean;
  /** Null when the check can be done at any time that day. */
  window: CheckWindow | null;
  completedAt: string | null;
  completedBy: TodayCheckItem["completedBy"];
};

export type TodayEntry = {
  key: string;
  checkItem: TodayCheckItem;
  form: CheckVersionSummary | null;
  isDeviation: boolean;
};

export type TodayDay = {
  date: string;
  isToday: boolean;
  isFuture: boolean;
  todo: TodayGroup[];
  later: TodayGroup[];
  done: TodayGroup[];
  entries: TodayEntry[];
  total: number;
  doneCount: number;
  deviationCount: number;
};

function isDeviation(checkItem: TodayCheckItem): boolean {
  return (
    checkItem.recordState === RECORD_STATE.ACTIVE &&
    checkItem.result === RECORD_RESULT.FAIL
  );
}

function toCheck(checkItem: TodayCheckItem, now: Temporal.Instant): TodayCheck {
  const isDone = checkItem.recordState === RECORD_STATE.ACTIVE;

  return {
    key: todayItemKey(checkItem),
    checkItem,
    status: isDone
      ? "completed"
      : deriveTodayCheckStatusFromOccurrence({
          recordState: RECORD_STATE.NONE,
          availableAt: Temporal.Instant.from(checkItem.availableAt),
          dueAt:
            checkItem.dueAt === null
              ? null
              : Temporal.Instant.from(checkItem.dueAt),
          now,
        }),
    isDone,
    isDeviation: isDeviation(checkItem),
  };
}

function windowOf(
  checkItem: TodayCheckItem,
  dayStart: Temporal.Instant,
  timeZone: string,
): CheckWindow | null {
  const availableAt = Temporal.Instant.from(checkItem.availableAt);
  const opensAt = isAfter(availableAt, dayStart)
    ? zonedTimeString(availableAt, timeZone)
    : null;
  const dueAt =
    checkItem.dueAt === null
      ? null
      : zonedTimeString(Temporal.Instant.from(checkItem.dueAt), timeZone);

  return opensAt === null && dueAt === null ? null : { opensAt, dueAt };
}

function toGroup(
  key: string,
  checkItems: TodayCheckItem[],
  response: TodayResponse,
  now: Temporal.Instant,
  dayStart: Temporal.Instant,
  timeZone: string,
): TodayGroup {
  const [first] = checkItems as [TodayCheckItem, ...TodayCheckItem[]];
  const checks = checkItems.map((checkItem) => toCheck(checkItem, now));
  const open = checks.filter((check) => !check.isDone);
  const latest = checks
    .filter((check) => check.checkItem.completedAt !== null)
    .sort((a, b) =>
      (b.checkItem.completedAt ?? "").localeCompare(
        a.checkItem.completedAt ?? "",
      ),
    )[0];

  return {
    key,
    checkScheduleId: first.checkScheduleId,
    title: first.title,
    scheduledTime: first.scheduledTime,
    form: response.checkVersions[first.checkVersionId] ?? null,
    checks,
    doneCount: checks.length - open.length,
    isComplete: open.length === 0,
    hasDeviation: checks.some((check) => check.isDeviation),
    isLate: open.some((check) => check.status === "overdue"),
    isLocked:
      open.length > 0 && open.every((check) => check.status === "upcoming"),
    window: windowOf(first, dayStart, timeZone),
    completedAt: latest?.checkItem.completedAt ?? null,
    completedBy: latest?.checkItem.completedBy ?? null,
  };
}

function byTime(a: TodayGroup, b: TodayGroup): number {
  return (
    a.scheduledTime.localeCompare(b.scheduledTime) ||
    a.title.localeCompare(b.title)
  );
}

/** Three states for staff: to do, later, done. Late is a flag on a to-do row, never its own list. */
export function buildTodayDay(
  response: TodayResponse,
  now: Temporal.Instant,
  timeZone: string,
): TodayDay {
  const todayDate = zonedDateString(now, timeZone);
  const isToday = response.date === todayDate;
  const nowTime = zonedTimeString(now, timeZone);
  const dayStart = startOfLocalDay(response.date, timeZone);

  const byKey = new Map<string, TodayCheckItem[]>();
  for (const checkItem of flatTodayChecks(response)) {
    const key = `${checkItem.checkScheduleId}|${checkItem.scheduledTime}|${checkItem.checkVersionId}`;
    const list = byKey.get(key);
    if (list) list.push(checkItem);
    else byKey.set(key, [checkItem]);
  }

  const todo: TodayGroup[] = [];
  const later: TodayGroup[] = [];
  const done: TodayGroup[] = [];

  for (const [key, checkItems] of byKey) {
    const group = toGroup(key, checkItems, response, now, dayStart, timeZone);
    if (group.isComplete) done.push(group);
    else if (group.isLate) todo.push(group);
    else if (group.isLocked || (isToday && group.scheduledTime > nowTime)) {
      later.push(group);
    } else todo.push(group);
  }

  todo.sort((a, b) => Number(b.isLate) - Number(a.isLate) || byTime(a, b));
  later.sort(byTime);
  done.sort(byTime);

  const entries = response.onDemand.entries.map((checkItem) => ({
    key: todayItemKey(checkItem),
    checkItem,
    form: response.checkVersions[checkItem.checkVersionId] ?? null,
    isDeviation: isDeviation(checkItem),
  }));

  return {
    date: response.date,
    isToday,
    isFuture: response.date > todayDate,
    todo,
    later,
    done,
    entries,
    total: byKey.size,
    doneCount: done.length,
    deviationCount: done.filter((group) => group.hasDeviation).length,
  };
}

export function findGroup(day: TodayDay, key: string): TodayGroup | null {
  return (
    [...day.todo, ...day.later, ...day.done].find(
      (group) => group.key === key,
    ) ?? null
  );
}

export type CheckShape = "inline" | "items" | "single";

/** One control is answered on each item's row; more open a form, per item when there are several. */
export function checkShape(group: TodayGroup): CheckShape {
  if (group.form && inlineField(group.form.definition)) return "inline";
  return group.checks.length > 1 ? "items" : "single";
}

type CheckRow = { check: TodayCheck; label: string };

export type CheckAreaGroup = {
  key: string;
  /** Null when a heading would only repeat the single row under it. */
  heading: string | null;
  rows: CheckRow[];
};

/** Rooms become headings; a room with one check keeps its full name on the row instead. */
export function groupChecksByArea(
  checks: readonly TodayCheck[],
  labels: { wholeRoom: string; fallback: string },
): CheckAreaGroup[] {
  const byArea = new Map<string, TodayCheck[]>();
  for (const check of checks) {
    const key = check.checkItem.area?.id ?? "";
    const list = byArea.get(key);
    if (list) list.push(check);
    else byArea.set(key, [check]);
  }

  return [...byArea].map(([key, list]) => {
    const area = list[0]?.checkItem.area ?? null;
    const grouped = area !== null && list.length > 1;

    return {
      key,
      heading: grouped ? area.name : null,
      rows: list.map((check) => {
        if (!grouped) {
          return {
            check,
            label: checkTargetLabel(check.checkItem) ?? labels.fallback,
          };
        }
        if (check.checkItem.targetId === area.id) {
          return { check, label: labels.wholeRoom };
        }
        return { check, label: check.checkItem.targetName ?? labels.fallback };
      }),
    };
  });
}
