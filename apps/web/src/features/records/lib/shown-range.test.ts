import { defaultRecordsDateRange } from "@haccp/shared";
import { describe, expect, it } from "vitest";
import { shownRange } from "./shown-range";

describe("shownRange", () => {
  it("follows the day until someone chooses a range", () => {
    expect(shownRange(null, "2026-12-29")).toEqual(
      defaultRecordsDateRange("2026-12-29"),
    );
    expect(shownRange(null, "2026-12-30").dateTo).toBe("2026-12-30");
  });

  it("keeps a chosen range on another day", () => {
    const chosen = { dateFrom: "2026-12-01", dateTo: "2026-12-29" };

    expect(shownRange(chosen, "2026-12-30")).toBe(chosen);
  });
});
