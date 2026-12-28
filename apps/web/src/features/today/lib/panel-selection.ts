import { findGroup, type TodayDay } from "./today-day";

/** The title still names a check that has left the day. */
export type Selection =
  | { type: "group"; key: string; title: string }
  | { type: "entry"; key: string; title: string }
  | { type: "log" };

/** What opens beside the list on a wide screen before anything is picked. */
function defaultSelection(day: TodayDay): Selection | null {
  const group =
    day.todo[0] ?? day.later.find((item) => !item.isLocked) ?? day.done[0];
  if (group) return { type: "group", key: group.key, title: group.title };
  const [entry] = day.entries;
  return entry
    ? { type: "entry", key: entry.key, title: entry.checkItem.title }
    : null;
}

export function selectionExists(day: TodayDay, selection: Selection): boolean {
  switch (selection.type) {
    case "group":
      return findGroup(day, selection.key) !== null;
    case "entry":
      return day.entries.some((entry) => entry.key === selection.key);
    case "log":
      return true;
  }
}

/** Returns `pinned` itself while it exists, since it is compared during render. */
export function pinnedSelection(
  day: TodayDay,
  pinned: Selection | null,
): Selection | null {
  return pinned && selectionExists(day, pinned)
    ? pinned
    : defaultSelection(day);
}
