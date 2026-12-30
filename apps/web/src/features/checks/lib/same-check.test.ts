import type { CheckResponse } from "@haccp/shared";
import { describe, expect, it } from "vitest";
import { sameCheck } from "./same-check";

const check = {
  check: {
    id: "check",
    updatedAt: "2026-12-29T10:00:00.000Z",
    latestVersion: { id: "version-1" },
  },
  schedules: [{ id: "schedule", updatedAt: "2026-12-29T10:00:00.000Z" }],
  reminders: [{ offsetMinutes: -10 }],
} as CheckResponse;

const LATER = "2026-12-29T11:00:00.000Z";

describe("sameCheck", () => {
  it("takes a copy for the same check", () => {
    expect(sameCheck(check, structuredClone(check))).toBe(true);
  });

  it.each<[string, (copy: CheckResponse) => void]>([
    ["name or category", (copy) => (copy.check.updatedAt = LATER)],
    ["fields", (copy) => (copy.check.latestVersion.id = "version-2")],
    ["schedule", (copy) => (copy.schedules[0].updatedAt = LATER)],
    ["reminders", (copy) => (copy.reminders = [])],
  ])("sees a change to the %s alone", (_, change) => {
    const copy = structuredClone(check);
    change(copy);

    expect(sameCheck(check, copy)).toBe(false);
  });
});
