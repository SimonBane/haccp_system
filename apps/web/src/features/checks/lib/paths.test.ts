import { describe, expect, it } from "vitest";
import { parseCheckCard, whenCardPath } from "./paths";

describe("check card links", () => {
  it("links to a check's When card", () => {
    expect(whenCardPath("f1")).toBe("/dashboard/checks/f1?card=when");
  });

  it("reads the card, and sends old schedule links to When", () => {
    expect(parseCheckCard({ card: "when" })).toBe("when");
    expect(parseCheckCard({ card: "what" })).toBe("what");
    expect(parseCheckCard({ tab: "schedule" })).toBe("when");
    expect(parseCheckCard({ tab: "schedule", schedule: "s1" })).toBe("when");
    expect(parseCheckCard({ schedule: "s1" })).toBe("when");
    expect(parseCheckCard({ tab: "preview" })).toBeNull();
    expect(parseCheckCard({ card: ["when"] })).toBeNull();
    expect(parseCheckCard({})).toBeNull();
  });
});
