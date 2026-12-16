import type { TargetResponse } from "@haccp/shared";
import { describe, expect, it } from "vitest";
import {
  areaWithDescendants,
  buildTargetRows,
  buildTargetTree,
  anyAreaOpen,
  expandableAreaIds,
  filterTargetTree,
  flattenAreas,
  moveDestinations,
  planDeletion,
  summarizeAreas,
  visibleSelection,
  withParts,
  type TargetListRow,
} from "./target-tree";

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

const items = [
  target("kitchen", "Kitchen", "area"),
  target("cold", "Cold room", "area", "kitchen"),
  target("mincer", "Mincer", "equipment", "kitchen"),
  target("fridge", "Fish fridge", "equipment", "cold"),
  target("probe", "Probe thermometer", "equipment"),
  target("corridor", "Corridor", "area"),
];

describe("buildTargetTree", () => {
  it("nests equipment and sub-areas under their area, sorted by name", () => {
    const tree = buildTargetTree(items);

    expect(tree.areas.map((node) => node.area.id)).toEqual([
      "corridor",
      "kitchen",
    ]);
    const kitchen = tree.areas[1];
    expect(kitchen.equipment.map((item) => item.id)).toEqual(["mincer"]);
    expect(kitchen.areas[0].equipment.map((item) => item.id)).toEqual([
      "fridge",
    ]);
    expect(tree.loose.map((item) => item.id)).toEqual(["probe"]);
  });

  it("keeps an item whose parent is gone at the top", () => {
    const tree = buildTargetTree([
      target("orphan", "Orphan", "equipment", "missing"),
    ]);

    expect(tree.loose.map((item) => item.id)).toEqual(["orphan"]);
  });
});

describe("components", () => {
  const withComponents = [
    target("kitchen", "Kitchen", "area"),
    target("mincer", "Mincer", "equipment", "kitchen"),
    target("walls", "Walls", "component", "kitchen"),
    target("ceiling", "Ceiling", "component", "kitchen"),
    target("bar", "Bar", "area"),
    target("bar-walls", "Walls", "component", "bar"),
  ];

  it("keeps components with their own area, apart from its equipment", () => {
    const kitchen = buildTargetTree(withComponents).areas.find(
      (node) => node.area.id === "kitchen",
    )!;

    expect(kitchen.components.map((item) => item.id)).toEqual([
      "ceiling",
      "walls",
    ]);
    expect(kitchen.equipment.map((item) => item.id)).toEqual(["mincer"]);
  });

  it("never lists a room's parts as rows of their own", () => {
    const rows = buildTargetRows(withComponents, {
      query: "",
      isOpen: () => true,
    });

    expect(describeRows(rows)).toEqual(["bar:0", "kitchen:0", "mincer:1"]);
  });

  it("shows the room when a search matches one of its parts", () => {
    const rows = buildTargetRows(withComponents, {
      query: "walls",
      isOpen: () => false,
    });

    expect(describeRows(rows)).toEqual(["bar:0", "kitchen:0"]);
  });

  it("only lets a room open when equipment or a room stands in it", () => {
    expect([...expandableAreaIds(withComponents)]).toEqual(["kitchen"]);
  });

  it("summarizes each room's parts by name and what stands in it", () => {
    const summary = summarizeAreas(withComponents);

    expect(summary.get("kitchen")).toEqual({
      parts: [withComponents[3], withComponents[2]],
      inside: 1,
    });
    expect(summary.get("bar")).toEqual({
      parts: [withComponents[5]],
      inside: 0,
    });
  });

  it("deletes a selected room's parts along with it", () => {
    expect([...withParts(withComponents, new Set(["bar"]))].sort()).toEqual([
      "bar",
      "bar-walls",
    ]);
  });
});

describe("filterTargetTree", () => {
  const tree = buildTargetTree(items);

  it("keeps the areas around matching equipment", () => {
    const result = filterTargetTree(tree, "fish");

    expect(result.areas.map((node) => node.area.id)).toEqual(["kitchen"]);
    expect(result.areas[0].equipment).toEqual([]);
    expect(result.areas[0].areas[0].equipment.map((i) => i.id)).toEqual([
      "fridge",
    ]);
    expect(result.loose).toEqual([]);
  });

  it("shows a matching area with all its contents", () => {
    const result = filterTargetTree(tree, "kitch");

    expect(result.areas[0].equipment.map((item) => item.id)).toEqual([
      "mincer",
    ]);
  });

  it("returns the tree untouched without a query", () => {
    expect(filterTargetTree(tree, "  ")).toBe(tree);
  });
});

function describeRows(rows: TargetListRow[]) {
  return rows.map((row) => `${row.target.id}:${row.depth}`);
}

describe("buildTargetRows", () => {
  const allOpen = () => true;

  it("lists rooms, then equipment in no room, at the same top level", () => {
    const rows = buildTargetRows(items, {
      query: "",
      isOpen: allOpen,
    });

    expect(describeRows(rows)).toEqual([
      "corridor:0",
      "kitchen:0",
      "cold:1",
      "fridge:2",
      "mincer:1",
      "probe:0",
    ]);
  });

  it("lists all equipment flat under the Equipment filter, each with its room", () => {
    const rows = buildTargetRows(items, {
      query: "",
      isOpen: () => false,
      filter: "equipment",
    });

    expect(describeRows(rows)).toEqual(["fridge:0", "mincer:0", "probe:0"]);
    expect(rows.map((row) => row.roomName)).toEqual([
      "Cold room",
      "Kitchen",
      undefined,
    ]);
  });

  it("searches only equipment under the Equipment filter", () => {
    const rows = buildTargetRows(items, {
      query: "kitch",
      isOpen: () => true,
      filter: "equipment",
    });

    expect(describeRows(rows)).toEqual([]);
  });

  it("keeps rooms and the rooms inside them under the Areas filter", () => {
    const rows = buildTargetRows(items, {
      query: "",
      isOpen: () => true,
      filter: "area",
    });

    expect(describeRows(rows)).toEqual(["corridor:0", "kitchen:0", "cold:1"]);
  });

  it("opens every matching branch while searching", () => {
    const rows = buildTargetRows(items, {
      query: "fish",
      isOpen: () => false,
    });

    expect(describeRows(rows)).toEqual(["kitchen:0", "cold:1", "fridge:2"]);
  });
});

describe("moveDestinations", () => {
  it("never offers a selected area or anything nested inside it", () => {
    expect(
      moveDestinations(items, new Set(["kitchen"])).map(({ area }) => area.id),
    ).toEqual(["corridor"]);
  });

  it("offers every area for selected equipment", () => {
    expect(
      moveDestinations(items, new Set(["probe"])).map(({ area }) => area.id),
    ).toEqual(["corridor", "kitchen", "cold"]);
  });
});

describe("planDeletion", () => {
  const ids = (list: TargetResponse[]) => list.map((item) => item.id);

  it("deletes children before the areas that hold them", () => {
    const plan = planDeletion(
      items,
      new Set(["kitchen", "cold", "fridge", "mincer"]),
    );

    expect(plan.waves.map(ids)).toEqual([
      ["fridge"],
      ["cold", "mincer"],
      ["kitchen"],
    ]);
    expect(plan.kept).toEqual([]);
  });

  it("keeps an area that would still hold something unselected", () => {
    const plan = planDeletion(items, new Set(["kitchen", "mincer"]));

    expect(ids(plan.kept)).toEqual(["kitchen"]);
    expect(plan.waves.map(ids)).toEqual([["mincer"]]);
  });
});

describe("visibleSelection", () => {
  it("drops a selected item that search or a closed area hides", () => {
    const rows = buildTargetRows(items, { query: "", isOpen: () => false });

    expect([
      ...visibleSelection(new Set(["kitchen", "mincer", "probe"]), rows),
    ]).toEqual(["kitchen", "probe"]);
  });
});

describe("areaWithDescendants", () => {
  it("collects the area and everything nested inside it", () => {
    expect([...areaWithDescendants(items, "kitchen")].sort()).toEqual([
      "cold",
      "fridge",
      "kitchen",
      "mincer",
    ]);
  });
});

describe("flattenAreas", () => {
  it("lists areas in tree order with their depth", () => {
    expect(
      flattenAreas(buildTargetTree(items)).map(
        ({ area, depth }) => `${area.id}:${depth}`,
      ),
    ).toEqual(["corridor:0", "kitchen:0", "cold:1"]);
  });
});

describe("expandableAreaIds", () => {
  it("lists every area that holds something, nested ones included", () => {
    expect([...expandableAreaIds(items)].sort()).toEqual(["cold", "kitchen"]);
  });

  it("only counts rooms inside rooms under the Areas filter", () => {
    expect([...expandableAreaIds(items, "area")]).toEqual(["kitchen"]);
  });

  it("opens nothing under the Equipment filter, which is flat", () => {
    expect(expandableAreaIds(items, "equipment").size).toBe(0);
  });
});

describe("anyAreaOpen", () => {
  const expandable = expandableAreaIds(items);
  const rowsFor = (closed: ReadonlySet<string>) =>
    buildTargetRows(items, {
      query: "",
      isOpen: (id) => !closed.has(id),
    });

  it("is true while a visible area with contents is open", () => {
    const closed = new Set<string>();
    expect(
      anyAreaOpen(rowsFor(closed), expandable, (id) => !closed.has(id)),
    ).toBe(true);
  });

  it("ignores an open area hidden inside a closed one", () => {
    const closed = new Set(["kitchen"]);
    expect(
      anyAreaOpen(rowsFor(closed), expandable, (id) => !closed.has(id)),
    ).toBe(false);
  });

  it("ignores empty areas, which cannot open", () => {
    const closed = new Set(["kitchen", "cold"]);
    expect(
      anyAreaOpen(rowsFor(closed), expandable, (id) => !closed.has(id)),
    ).toBe(false);
  });
});
