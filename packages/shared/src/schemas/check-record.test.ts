import { describe, expect, it } from "vitest";
import {
  onDemandRecordInputSchema,
  checkRecordInputSchema,
  checkRecordResponseSchema,
} from "./check-record.js";

describe("checkRecordInputSchema", () => {
  it("accepts answers keyed by field id", () => {
    const result = checkRecordInputSchema.safeParse({
      values: { temperature: 3.2, cleaned: true, decision: "accepted" },
    });
    expect(result.success).toBe(true);
  });

  it("accepts an empty answer set for a mark-as-done check", () => {
    expect(checkRecordInputSchema.safeParse({ values: {} }).success).toBe(true);
  });

  it("rejects answers that are objects", () => {
    const result = checkRecordInputSchema.safeParse({
      values: { temperature: { value: 3 } },
    });
    expect(result.success).toBe(false);
  });

  it("rejects a field id with spaces", () => {
    const result = checkRecordInputSchema.safeParse({
      values: { "bad id": 1 },
    });
    expect(result.success).toBe(false);
  });

  it("trims a corrective note", () => {
    const result = checkRecordInputSchema.safeParse({
      values: {},
      correctiveNote: "  Moved stock  ",
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.correctiveNote).toBe("Moved stock");
    }
  });
});

describe("checkRecordResponseSchema — removed M0 fields", () => {
  it("does not expose organizationId, locationId, last-edited fields, or a void reason", () => {
    const keys = Object.keys(checkRecordResponseSchema.shape);

    expect(keys).not.toContain("organizationId");
    expect(keys).not.toContain("locationId");
    expect(keys).not.toContain("lastEditedAt");
    expect(keys).not.toContain("lastEditedByUserId");
    expect(keys).not.toContain("voidReason");
  });
});

describe("onDemandRecordInputSchema", () => {
  const base = {
    values: { cleaned: true },
    checkVersionId: "11111111-1111-4111-8111-111111111111",
    targetId: null,
    entryDate: "2026-11-19",
    entryTime: "09:30",
  };

  it("accepts a location-level entry", () => {
    expect(onDemandRecordInputSchema.safeParse(base).success).toBe(true);
  });

  it("rejects an impossible date or a malformed time", () => {
    expect(
      onDemandRecordInputSchema.safeParse({ ...base, entryDate: "2026-02-30" })
        .success,
    ).toBe(false);
    expect(
      onDemandRecordInputSchema.safeParse({ ...base, entryTime: "9:30" })
        .success,
    ).toBe(false);
  });
});
