import { TARGET_KIND, type TargetResponse } from "@haccp/shared";
import {
  groupByRoom,
  STANDALONE_GROUP_KEY,
} from "@/features/task-templates/lib/group-targets";

export type ChecklistRoom = {
  room: TargetResponse;
  /** Its components, then its equipment; a room inside it is a room of its own. */
  items: TargetResponse[];
};

export type Checklist = {
  rooms: ChecklistRoom[];
  /** Items in no room, listed after the rooms as plain rows. */
  loose: TargetResponse[];
};

export type ChecklistMatch = {
  target: TargetResponse;
  /** The room an item sits in, named beside it once the list is flat. */
  room: TargetResponse | null;
};

export function buildChecklist(targets: readonly TargetResponse[]): Checklist {
  const rooms: ChecklistRoom[] = [];
  let loose: TargetResponse[] = [];
  for (const group of groupByRoom(targets, targets, "")) {
    if (group.key === STANDALONE_GROUP_KEY) {
      loose = group.items;
      continue;
    }
    const room = group.items.find((item) => item.id === group.key);
    if (room?.kind !== TARGET_KIND.AREA) continue;
    rooms.push({
      room,
      items: group.items.filter((item) => item.id !== room.id),
    });
  }
  return { rooms, loose };
}

/** A flat list of matches in list order; a room that matches brings everything in it. */
export function searchChecklist(
  checklist: Checklist,
  query: string,
): ChecklistMatch[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [];
  const matches = (item: TargetResponse) =>
    item.name.toLowerCase().includes(needle);

  const fromRooms = checklist.rooms.flatMap(({ room, items }) => {
    if (matches(room)) {
      return [
        { target: room, room: null },
        ...items.map((item) => ({ target: item, room })),
      ];
    }
    return items.filter(matches).map((item) => ({ target: item, room }));
  });
  const fromLoose = checklist.loose
    .filter(matches)
    .map((item) => ({ target: item, room: null }));
  return [...fromRooms, ...fromLoose];
}

export function toggleSelected(
  selected: readonly string[],
  id: string,
): string[] {
  return selected.includes(id)
    ? selected.filter((value) => value !== id)
    : [...selected, id];
}

export function setSelected(
  selected: readonly string[],
  ids: readonly string[],
  on: boolean,
): string[] {
  if (!on) return selected.filter((value) => !ids.includes(value));
  return [...selected, ...ids.filter((id) => !selected.includes(id))];
}
