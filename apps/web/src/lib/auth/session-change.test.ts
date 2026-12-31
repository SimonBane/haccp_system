import { describe, expect, it } from "vitest";
import { sessionChange, type Identity } from "./session-change";

const ann: Identity = { userId: "ann", orgId: "butcher" };

describe("sessionChange", () => {
  it.each<[string, Identity, Identity, ReturnType<typeof sessionChange>]>([
    ["the same person and company", ann, { ...ann }, null],
    ["nobody", ann, { userId: null, orgId: null }, "signed-out"],
    ["another person", ann, { ...ann, userId: "ben" }, "switched"],
    ["another company", ann, { ...ann, orgId: "bakery" }, "switched"],
    ["no company any more", ann, { ...ann, orgId: null }, "switched"],
    // Clerk can name the company a moment after the person; reloading for it could go on forever.
    ["a company named late", { ...ann, orgId: null }, ann, null],
  ])("%s", (_, first, now, expected) => {
    expect(sessionChange(first, now)).toBe(expected);
  });
});
