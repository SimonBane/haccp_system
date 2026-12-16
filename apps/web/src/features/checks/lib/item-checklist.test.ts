import type { TargetResponse } from "@haccp/shared";
import { describe, expect, it } from "vitest";
import {
  buildChecklist,
  searchChecklist,
  setSelected,
  toggleSelected,
} from "./item-checklist";

function target(
  id: string,
  name: string,
  kind: TargetResponse["kind"],
  parentId: string | null = null,
): TargetResponse {
  return {
    id,
    locationId: "loc",
    name,
    kind,
    parentId,
    limits: {},
    scheduleCount: 0,
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
  };
}

const kitchen = target("kitchen", "Kitchen", "area");
const store = target("store", "Cold store", "area");
const empty = target("empty", "Back office", "area");
const walls = target("walls", "Walls", "component", "kitchen");
const slicer = target("slicer", "Slicer", "equipment", "kitchen");
const walkIn = target("walk-in", "Walk-in fridge", "equipment", "store");
const probe = target("probe", "Probe", "equipment");
const van = target("van", "Van fridge", "equipment");
const all = [van, slicer, store, walls, kitchen, probe, walkIn, empty];

const names = (targets: readonly TargetResponse[]) =>
  targets.map((item) => item.name);

describe("buildChecklist", () => {
  it("lists rooms by name with what is in them, then items in no room as plain rows", () => {
    const checklist = buildChecklist(all);

    expect(
      checklist.rooms.map(({ room, items }) => [room.name, names(items)]),
    ).toEqual([
      ["Back office", []],
      ["Cold store", ["Walk-in fridge"]],
      ["Kitchen", ["Walls", "Slicer"]],
    ]);
    expect(names(checklist.loose)).toEqual(["Probe", "Van fridge"]);
  });

  it("keeps a room inside a room as its own row, not as an item of its parent", () => {
    const prep = target("prep", "Prep corner", "area", "kitchen");
    const board = target("board", "Board", "equipment", "prep");

    const checklist = buildChecklist([...all, prep, board]);

    expect(
      checklist.rooms.map(({ room, items }) => [room.name, names(items)]),
    ).toEqual([
      ["Back office", []],
      ["Cold store", ["Walk-in fridge"]],
      ["Kitchen", ["Walls", "Slicer"]],
      ["Prep corner", ["Board"]],
    ]);
  });
});

describe("searchChecklist", () => {
  const checklist = buildChecklist(all);
  const describeRows = (query: string) =>
    searchChecklist(checklist, query).map(
      ({ target: item, room }) =>
        `${item.name}${room ? ` · ${room.name}` : ""}`,
    );

  it("matches on the item's own name, case-insensitively, naming its room", () => {
    expect(describeRows("FRIDGE")).toEqual([
      "Walk-in fridge · Cold store",
      "Van fridge",
    ]);
  });

  it("returns a matching room with everything in it", () => {
    expect(describeRows("kitch")).toEqual([
      "Kitchen",
      "Walls · Kitchen",
      "Slicer · Kitchen",
    ]);
  });

  it("returns nothing for a blank query", () => {
    expect(describeRows("  ")).toEqual([]);
  });
});

describe("selection helpers", () => {
  it("toggles one id, keeping the order of what was chosen first", () => {
    expect(toggleSelected(["a", "b"], "c")).toEqual(["a", "b", "c"]);
    expect(toggleSelected(["a", "b", "c"], "b")).toEqual(["a", "c"]);
  });

  it("adds only what is missing and removes only what is listed", () => {
    expect(setSelected(["a", "b"], ["b", "c"], true)).toEqual(["a", "b", "c"]);
    expect(setSelected(["a", "b", "c"], ["a", "c"], false)).toEqual(["b"]);
  });
});
