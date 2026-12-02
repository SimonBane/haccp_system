import {
  RECORD_DISPLAY_STATE,
  RECORD_ENTRY_STATE,
  RECORD_KIND,
  RECORD_RESULT,
  RECORD_TIMING,
  type FormDefinition,
  type RecordItem,
} from "@haccp/shared";
import { describe, expect, it } from "vitest";
import {
  expandRooms,
  foldRecordsByRoom,
  foldsByRoom,
  recordNameInRoom,
  roomExceptions,
  roomOutcome,
  roomRecorders,
  type RecordsRow,
} from "./record-rooms";
import { RECORD_OUTCOME } from "./records-outcome";

const MARIA = { id: "55555555-5555-4555-8555-555555555555", firstName: "Maria", lastName: "Ivanova" };
const IVAN = { id: "66666666-6666-4666-8666-666666666666", firstName: "Ivan", lastName: "Petrov" };
const CUTTING = { id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa", name: "Cutting room" };
const STORAGE = { id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb", name: "Storage" };

let nextId = 0;

/** A recorded cleaning check of one surface at 08:00. */
function surface(name: string, overrides: Partial<RecordItem> = {}): RecordItem {
  nextId += 1;
  const id = `00000000-0000-4000-8000-${String(nextId).padStart(12, "0")}`;
  const area = overrides.area === undefined ? CUTTING : overrides.area;
  return {
    id,
    kind: RECORD_KIND.SCHEDULED,
    occurrenceId: id,
    taskTemplateId: "22222222-2222-4222-8222-222222222222",
    entryDate: "2026-11-26",
    entryTime: "08:00",
    availableAt: "2026-11-26T06:00:00.000Z",
    dueAt: "2026-11-26T07:00:00.000Z",
    title: "Cleaning",
    formVersionId: "77777777-7777-4777-8777-777777777777",
    category: "cleaning",
    targetId: id,
    targetName: name,
    targetKind: area ? "component" : "equipment",
    resolvedLimits: {},
    displayState: RECORD_DISPLAY_STATE.SUBMITTED,
    recordState: RECORD_ENTRY_STATE.SUBMITTED,
    timing: RECORD_TIMING.ON_TIME,
    result: RECORD_RESULT.NOT_EVALUATED,
    record: {
      recordId: id,
      createdAt: "2026-11-26T06:05:00.000Z",
      createdBy: MARIA,
      recordedAt: "2026-11-26T06:05:00.000Z",
      recordedBy: MARIA,
      voidedAt: null,
      voidedBy: null,
      values: { cleaned: { type: "checkbox", value: true } },
      correctiveAction: null,
    },
    ...overrides,
    area,
  };
}

function missed(name: string, overrides: Partial<RecordItem> = {}): RecordItem {
  return surface(name, {
    displayState: RECORD_DISPLAY_STATE.MISSED,
    recordState: RECORD_ENTRY_STATE.NONE,
    timing: RECORD_TIMING.NOT_SUBMITTED,
    record: null,
    ...overrides,
  });
}

const always = () => true;

/** "room:Cutting room(2)" or the record's item name, so a fold reads at a glance. */
function shape(rows: readonly RecordsRow[]): string[] {
  return rows.map((row) =>
    row.kind === "room"
      ? `room:${row.room.area.name}(${row.room.items.length})`
      : (row.item.targetName ?? row.item.title),
  );
}

describe("foldRecordsByRoom", () => {
  it("folds one check's rows that share a room into a single row where the first one stood", () => {
    const fridge = surface("Fridge", { area: null, title: "Fridge temperature" });
    const rows = foldRecordsByRoom(
      [surface("Floor"), surface("Walls"), fridge, surface("Ceiling")],
      always,
    );

    expect(shape(rows)).toEqual(["room:Cutting room(3)", "Fridge"]);
  });

  it("keeps the room's rows in the order they arrived", () => {
    const [floor, walls] = [surface("Floor"), surface("Walls")];
    const [row] = foldRecordsByRoom([floor, walls], always);

    expect(row).toMatchObject({ kind: "room", room: { items: [floor, walls] } });
  });

  it("leaves a room with a single row as that row", () => {
    const rows = foldRecordsByRoom(
      [surface("Floor"), surface("Floor", { area: STORAGE })],
      always,
    );

    expect(shape(rows)).toEqual(["Floor", "Floor"]);
    expect(rows.map((row) => row.kind === "record" && row.item.area?.name)).toEqual([
      "Cutting room",
      "Storage",
    ]);
  });

  it("keeps rooms, checks, times and days apart", () => {
    const other = { taskTemplateId: "33333333-3333-4333-8333-333333333333" };
    const rows = foldRecordsByRoom(
      [
        surface("Floor"),
        surface("Walls"),
        surface("Floor", { area: STORAGE }),
        surface("Walls", { area: STORAGE }),
        surface("Floor", other),
        surface("Walls", other),
        surface("Floor", { entryTime: "14:00" }),
        surface("Walls", { entryTime: "14:00" }),
        surface("Floor", { entryDate: "2026-11-27" }),
        surface("Walls", { entryDate: "2026-11-27" }),
      ],
      always,
    );

    expect(shape(rows)).toEqual([
      "room:Cutting room(2)",
      "room:Storage(2)",
      "room:Cutting room(2)",
      "room:Cutting room(2)",
      "room:Cutting room(2)",
    ]);
    expect(new Set(rows.map((row) => row.kind === "room" && row.room.key)).size).toBe(5);
  });

  it("folds on-demand entries of one form apart from a scheduled check", () => {
    const onDemand = {
      kind: RECORD_KIND.ON_DEMAND,
      occurrenceId: null,
      taskTemplateId: null,
    };
    const rows = foldRecordsByRoom(
      [
        surface("Floor"),
        surface("Walls"),
        surface("Floor", onDemand),
        surface("Walls", onDemand),
      ],
      always,
    );

    expect(shape(rows)).toEqual(["room:Cutting room(2)", "room:Cutting room(2)"]);
  });

  it("never folds a row outside any area", () => {
    const rows = foldRecordsByRoom(
      [surface("Van", { area: null }), surface("Trailer", { area: null })],
      always,
    );

    expect(shape(rows)).toEqual(["Van", "Trailer"]);
  });

  it("never folds rows the caller keeps apart", () => {
    const rows = foldRecordsByRoom([surface("Floor"), surface("Walls")], () => false);

    expect(shape(rows)).toEqual(["Floor", "Walls"]);
  });
});

describe("expandRooms", () => {
  const [floor, walls] = [surface("Floor"), surface("Walls")];
  const fridge = surface("Fridge", { area: null });
  const folded = foldRecordsByRoom([floor, walls, fridge], always);
  const room = folded[0]?.kind === "room" ? folded[0].room : null;

  it("keeps a closed room as one row", () => {
    expect(expandRooms(folded, new Set())).toEqual([
      { kind: "room", room, expanded: false },
      { kind: "record", item: fridge, room: null },
    ]);
  });

  it("lists an open room's rows under it, each knowing its room", () => {
    expect(expandRooms(folded, new Set([room!.key]))).toEqual([
      { kind: "room", room, expanded: true },
      { kind: "record", item: floor, room },
      { kind: "record", item: walls, room },
      { kind: "record", item: fridge, room: null },
    ]);
  });
});

describe("foldsByRoom", () => {
  const field = (type: string) =>
    ({ id: type, type, label: type }) as unknown as FormDefinition["fields"][number];

  it("folds a checklist, whose answers read the same on every row", () => {
    expect(foldsByRoom({ fields: [field("checkbox"), field("choice")] } as FormDefinition)).toBe(true);
  });

  it("keeps a form with a reading one row per item, so the reading stays in view", () => {
    expect(foldsByRoom({ fields: [field("checkbox"), field("measurement")] } as FormDefinition)).toBe(false);
  });

  it("does not fold a row whose form is unknown", () => {
    expect(foldsByRoom(null)).toBe(false);
  });
});

describe("room summaries", () => {
  const room = (items: RecordItem[]) => {
    const [row] = foldRecordsByRoom(items, always);
    if (row?.kind !== "room") throw new Error("expected a room row");
    return row.room;
  };

  it("takes the outcome that most needs a look", () => {
    const failed = surface("Floor", { result: RECORD_RESULT.FAIL });
    const passed = surface("Door", { result: RECORD_RESULT.PASS });

    expect(roomOutcome(room([surface("Walls"), missed("Ceiling"), failed]))).toBe(RECORD_OUTCOME.ATTENTION);
    expect(roomOutcome(room([surface("Walls"), missed("Ceiling")]))).toBe(RECORD_OUTCOME.MISSED);
    expect(roomOutcome(room([surface("Walls"), passed]))).toBe(RECORD_OUTCOME.RECORDED);
    expect(roomOutcome(room([passed, surface("Sink", { result: RECORD_RESULT.PASS })]))).toBe(RECORD_OUTCOME.PASSED);
  });

  it("lists the rows that are not simply done, worst first", () => {
    const failed = surface("Floor", { result: RECORD_RESULT.FAIL });
    const late = missed("Ceiling");

    expect(roomExceptions(room([surface("Walls"), late, failed]))).toEqual([failed, late]);
    expect(roomExceptions(room([surface("Walls"), surface("Floor")]))).toEqual([]);
  });

  it("names nothing when the whole room shares one outcome its badge already states", () => {
    expect(roomExceptions(room([missed("Walls"), missed("Floor")]))).toEqual([]);
  });

  it("still names every row of a room that failed throughout", () => {
    const failed = [
      surface("Floor", { result: RECORD_RESULT.FAIL }),
      surface("Walls", { result: RECORD_RESULT.FAIL }),
    ];

    expect(roomExceptions(room(failed))).toEqual(failed);
  });

  it("names each person who recorded in the room once", () => {
    const byIvan = surface("Floor");
    byIvan.record = { ...byIvan.record!, recordedBy: IVAN };

    expect(roomRecorders(room([surface("Walls"), byIvan, surface("Door"), missed("Ceiling")]))).toEqual([MARIA, IVAN]);
    expect(roomRecorders(room([missed("Walls"), missed("Floor")]))).toEqual([]);
  });
});

describe("recordNameInRoom", () => {
  it("is the item's own name, component or equipment", () => {
    expect(recordNameInRoom(surface("Floor"), CUTTING)).toBe("Floor");
    expect(
      recordNameInRoom(surface("Slicer", { targetKind: "equipment" }), CUTTING),
    ).toBe("Slicer");
  });

  it("has no name for the room itself", () => {
    expect(
      recordNameInRoom(
        surface(CUTTING.name, { targetId: CUTTING.id, targetKind: "area" }),
        CUTTING,
      ),
    ).toBeNull();
  });
});
