import {
  FIELD_TYPE,
  targetNameInArea,
  type FormDefinition,
  type RecordItem,
  type TargetArea,
  type UserSummary,
} from "@haccp/shared";
import {
  RECORD_OUTCOME,
  recordOutcome,
  type RecordOutcome,
} from "./records-outcome";

/** One check's rows in one room, at one time. */
export type RecordsRoom = {
  key: string;
  area: TargetArea;
  title: string;
  entryDate: string;
  entryTime: string;
  items: RecordItem[];
};

export type RecordsRow =
  | { kind: "record"; item: RecordItem }
  | { kind: "room"; room: RecordsRoom };

/** A reading is what the reader came for, so only forms without one fold. */
export function foldsByRoom(definition: FormDefinition | null): boolean {
  return (
    definition !== null &&
    definition.fields.every((field) => field.type !== FIELD_TYPE.MEASUREMENT)
  );
}

function roomKey(item: RecordItem, area: TargetArea): string {
  return [
    item.entryDate,
    item.entryTime,
    item.taskTemplateId ?? item.formVersionId,
    area.id,
  ].join("|");
}

/** Folds within the rows given: a room split across two pages shows on each with the rows that page holds. */
export function foldRecordsByRoom(
  items: readonly RecordItem[],
  folds: (item: RecordItem) => boolean,
): RecordsRow[] {
  const rooms = new Map<string, RecordsRoom>();
  const keyed = items.map((item) => {
    if (!item.area || !folds(item)) return { item, room: null };

    const key = roomKey(item, item.area);
    let room = rooms.get(key);
    if (!room) {
      room = {
        key,
        area: item.area,
        title: item.title,
        entryDate: item.entryDate,
        entryTime: item.entryTime,
        items: [],
      };
      rooms.set(key, room);
    }
    room.items.push(item);
    return { item, room };
  });

  const placed = new Set<string>();
  return keyed.flatMap(({ item, room }): RecordsRow[] => {
    if (!room || room.items.length < 2) return [{ kind: "record", item }];
    if (placed.has(room.key)) return [];
    placed.add(room.key);
    return [{ kind: "room", room }];
  });
}

/** What most needs a look comes first. */
const OUTCOME_PRIORITY: readonly RecordOutcome[] = [
  RECORD_OUTCOME.ATTENTION,
  RECORD_OUTCOME.MISSED,
  RECORD_OUTCOME.OPEN,
  RECORD_OUTCOME.RECORDED,
  RECORD_OUTCOME.PASSED,
  RECORD_OUTCOME.VOIDED,
];

function priority(item: RecordItem): number {
  return OUTCOME_PRIORITY.indexOf(recordOutcome(item));
}

export function roomOutcome(room: RecordsRoom): RecordOutcome {
  return OUTCOME_PRIORITY[Math.min(...room.items.map(priority))]!;
}

const DONE: readonly RecordOutcome[] = [
  RECORD_OUTCOME.PASSED,
  RECORD_OUTCOME.RECORDED,
];

/** The rows a folded room has to name, since its one badge cannot; none when the badge speaks for every row. */
export function roomExceptions(room: RecordsRoom): RecordItem[] {
  const outcomes = new Set(room.items.map(recordOutcome));
  if (outcomes.size === 1 && !outcomes.has(RECORD_OUTCOME.ATTENTION)) return [];

  return room.items
    .filter((item) => !DONE.includes(recordOutcome(item)))
    .sort((a, b) => priority(a) - priority(b));
}

export function roomDoneCount(room: RecordsRoom): number {
  return room.items.filter((item) => DONE.includes(recordOutcome(item))).length;
}

export function roomRecorders(room: RecordsRoom): UserSummary[] {
  const people = new Map<string, UserSummary>();
  for (const item of room.items) {
    const person = item.record?.recordedBy;
    if (person && !people.has(person.id)) people.set(person.id, person);
  }
  return [...people.values()];
}

/** The row's name under its room; null when the row is the room itself. */
export function recordNameInRoom(
  item: RecordItem,
  area: TargetArea,
): string | null {
  if (item.targetId === area.id) return null;
  return targetNameInArea(item.targetName ?? item.title, area.name);
}

/** What the list renders: a room row, then its rows while it is open. */
export type RecordsListRow =
  | { kind: "record"; item: RecordItem; room: RecordsRoom | null }
  | { kind: "room"; room: RecordsRoom; expanded: boolean };

export function expandRooms(
  rows: readonly RecordsRow[],
  open: ReadonlySet<string>,
): RecordsListRow[] {
  return rows.flatMap((row): RecordsListRow[] => {
    if (row.kind === "record") {
      return [{ kind: "record", item: row.item, room: null }];
    }
    const expanded = open.has(row.room.key);
    return [
      { kind: "room", room: row.room, expanded },
      ...(expanded
        ? row.room.items.map(
            (item): RecordsListRow => ({ kind: "record", item, room: row.room }),
          )
        : []),
    ];
  });
}

export function toggleRoom(
  open: ReadonlySet<string>,
  key: string,
): ReadonlySet<string> {
  const next = new Set(open);
  if (!next.delete(key)) next.add(key);
  return next;
}
