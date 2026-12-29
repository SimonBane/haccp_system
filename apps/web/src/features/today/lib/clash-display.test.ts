import { describe, expect, it } from "vitest";
import { clashDisplay } from "./clash-display";

const SAVED = "2026-12-28T08:42:00.000Z";
const LATER = "2026-12-28T08:45:00.000Z";

const asked = {
  recordedAt: SAVED,
  putAside: undefined,
  isBusy: false,
};

describe("clashDisplay", () => {
  it("shows nothing without another record", () => {
    expect(clashDisplay({ ...asked, recordedAt: null })).toBeNull();
  });

  it("asks in a popup", () => {
    expect(clashDisplay(asked)).toBe("popup");
  });

  it("waits while the answer is being typed", () => {
    expect(clashDisplay({ ...asked, isBusy: true })).toBeNull();
  });

  it("leaves the choice in the form once the popup is closed", () => {
    expect(clashDisplay({ ...asked, putAside: SAVED })).toBe("card");
    expect(clashDisplay({ ...asked, putAside: SAVED, isBusy: true })).toBe(
      "card",
    );
  });

  it("asks again about a record saved since", () => {
    expect(clashDisplay({ ...asked, recordedAt: LATER, putAside: SAVED })).toBe(
      "popup",
    );
  });
});
