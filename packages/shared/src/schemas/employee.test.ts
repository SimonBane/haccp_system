import { describe, expect, it } from "vitest";
import {
  ORG_ROLE,
  createEmployeeSchema,
  inviteEmployeeSchema,
  updateEmployeeProfileSchema,
} from "../index.js";

const LOCATION = "7b0e5a0e-3c58-4a53-9a7e-2f1d4b6c8e10";
const base = { firstName: "Иван", lastName: "Петров", locationIds: [LOCATION] };
const rules = (input: unknown) =>
  createEmployeeSchema
    .safeParse(input)
    .error?.issues.map((i) => [
      i.path.join("."),
      (i as { params?: { rule?: string } }).params?.rule,
    ]);

describe("createEmployeeSchema", () => {
  it("accepts staff with no email and defaults the role to employee", () => {
    expect(createEmployeeSchema.parse(base)).toMatchObject({
      role: ORG_ROLE.EMPLOYEE,
    });
  });
  it("needs an email to invite", () => {
    expect(rules({ ...base, inviteNow: true })).toContainEqual([
      "email",
      "emailRequiredForAccess",
    ]);
  });
  it("needs an email for an admin", () => {
    expect(
      rules({ ...base, role: ORG_ROLE.ADMIN, locationIds: [] }),
    ).toContainEqual(["email", "emailRequiredForAccess"]);
  });
  it("still needs a location for a non-admin", () => {
    expect(rules({ ...base, locationIds: [] })).toContainEqual([
      "locationIds",
      "locationsRequired",
    ]);
  });
  it("trims a position and rejects one over 100 characters", () => {
    expect(
      createEmployeeSchema.parse({ ...base, position: "  Месар " }).position,
    ).toBe("Месар");
    expect(
      createEmployeeSchema.safeParse({ ...base, position: "x".repeat(101) })
        .success,
    ).toBe(false);
  });
});

describe("updateEmployeeProfileSchema", () => {
  it("accepts a position alone, including null to clear it", () => {
    expect(
      updateEmployeeProfileSchema.safeParse({ position: "Продавач" }).success,
    ).toBe(true);
    expect(
      updateEmployeeProfileSchema.safeParse({ position: null }).success,
    ).toBe(true);
  });
});

describe("inviteEmployeeSchema", () => {
  it("accepts an empty body, and rejects a malformed email", () => {
    expect(inviteEmployeeSchema.safeParse({}).success).toBe(true);
    expect(inviteEmployeeSchema.safeParse({ email: "nope" }).success).toBe(
      false,
    );
  });
});
