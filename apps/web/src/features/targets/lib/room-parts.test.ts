import type { TargetResponse } from "@haccp/shared";
import { describe, expect, it } from "vitest";
import {
  addPart,
  partChoices,
  planPartChanges,
  togglePart,
} from "./room-parts";

function part(id: string, name: string): TargetResponse {
  return {
    id,
    locationId: "loc",
    name,
    kind: "component",
    parentId: "room",
    limits: {},
    scheduleCount: 0,
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
  };
}

const floor = part("floor", "Floor");
const walls = part("walls", "Walls");

describe("planPartChanges", () => {
  it("adds new names and removes the parts no longer listed", () => {
    expect(
      planPartChanges(
        [floor, walls],
        [
          { id: "floor", name: "Floor" },
          { id: null, name: "Ceiling" },
        ],
      ),
    ).toEqual({ add: ["Ceiling"], remove: [walls] });
  });

  it("changes nothing when the list is the same", () => {
    expect(planPartChanges([floor], [{ id: "floor", name: "Floor" }])).toEqual({
      add: [],
      remove: [],
    });
  });
});

describe("partChoices", () => {
  it("lists saved parts, then suggestions, then new names, each once whatever its case", () => {
    expect(
      partChoices(
        [floor],
        ["Door", "floor", "Walls"],
        [
          { id: "floor", name: "Floor" },
          { id: null, name: "Window" },
          { id: null, name: "door" },
        ],
      ),
    ).toEqual(["Floor", "Door", "Walls", "Window"]);
  });

  it("keeps a saved part on offer after it is turned off, so it can come back", () => {
    expect(partChoices([floor, walls], [], [])).toEqual(["Floor", "Walls"]);
  });
});

describe("togglePart", () => {
  it("turns a chosen part off, whatever its case", () => {
    expect(
      togglePart([{ id: "floor", name: "Floor" }], [floor], "floor"),
    ).toEqual([]);
  });

  it("brings a saved part back under its own id, so its checks stay", () => {
    expect(togglePart([], [floor], "floor")).toEqual([
      { id: "floor", name: "Floor" },
    ]);
  });

  it("adds a name the room never had as a new part", () => {
    expect(togglePart([], [floor], " Sink ")).toEqual([
      { id: null, name: "Sink" },
    ]);
  });
});

describe("addPart", () => {
  const draft = [{ id: "floor", name: "Floor" }];

  it("ignores a blank name", () => {
    expect(addPart(draft, [floor], "   ")).toBe(draft);
  });

  it("leaves a part that is already chosen alone instead of turning it off", () => {
    expect(addPart(draft, [floor], " floor ")).toBe(draft);
  });

  it("adds a new name", () => {
    expect(addPart(draft, [floor], "Door")).toEqual([
      ...draft,
      { id: null, name: "Door" },
    ]);
  });
});
