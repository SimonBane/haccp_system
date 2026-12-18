import { describe, expect, it } from "vitest";
import {
  checkApiPath,
  checkPath,
  parseCheckCard,
  parseCheckTab,
  whenCardPath,
} from "./paths";

describe("check paths", () => {
  it("keeps the build tab out of the URL and reads unknown tabs as build", () => {
    expect(checkPath("f1")).toBe("/dashboard/checks/f1");
    expect(checkPath("f1", "build")).toBe("/dashboard/checks/f1");
    expect(parseCheckTab("preview")).toBe("preview");
    expect(parseCheckTab(["preview"])).toBe("build");
    expect(parseCheckTab(undefined)).toBe("build");
  });

  it("has no schedule tab", () => {
    expect(parseCheckTab("schedule")).toBe("build");
    expect(checkPath("f1", "preview")).toBe("/dashboard/checks/f1?tab=preview");
  });
});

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

  it("builds the save URL from the location the check was opened at", () => {
    expect(checkApiPath("loc-a", null)).toBe("/locations/loc-a/checks");
    expect(checkApiPath("loc-a", "check-1")).toBe(
      "/locations/loc-a/checks/check-1",
    );
  });
});
