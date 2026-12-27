import {
  ORG_ROLE,
  type EmployeeResponse,
  currentInstant,
  instantToIso,
} from "@haccp/shared";
import { describe, expect, it } from "vitest";
import {
  buildEmployeeFormSchema,
  displayName,
  type EmployeeFormValues,
  employeeSubtitle,
  filterEmployees,
  hasAppAccess,
  initials,
  resolveEmployeeSavePlan,
  resolveEmployeeSaveSteps,
  sameLocationIds,
} from "./utils";

const LOCATION_A = "00000000-0000-4000-8000-00000000loc1";
const LOCATION_B = "00000000-0000-4000-8000-00000000loc2";

function employee(overrides: Partial<EmployeeResponse> = {}): EmployeeResponse {
  return {
    id: "00000000-0000-4000-8000-00000000emp1",
    email: "emil@example.test",
    firstName: "Emil",
    lastName: "Employee",
    position: null,
    role: "org:employee",
    status: "active",
    locationIds: [LOCATION_A],
    locations: [],
    invitedAt: null,
    user: {
      id: "00000000-0000-4000-8000-00000000usr1",
      clerkUserId: "user_test",
      firstName: "Emil",
      lastName: "Employee",
      email: "emil@example.test",
      imageUrl: "",
      hasImage: false,
    },
    createdAt: instantToIso(currentInstant()),
    updatedAt: instantToIso(currentInstant()),
    ...overrides,
  };
}

describe("sameLocationIds", () => {
  it("is true for the same set regardless of order", () => {
    expect(
      sameLocationIds([LOCATION_A, LOCATION_B], [LOCATION_B, LOCATION_A]),
    ).toBe(true);
  });

  it("is false when lengths differ", () => {
    expect(sameLocationIds([LOCATION_A], [LOCATION_A, LOCATION_B])).toBe(false);
  });

  it("is false when the sets differ", () => {
    expect(sameLocationIds([LOCATION_A], [LOCATION_B])).toBe(false);
  });
});

describe("resolveEmployeeSavePlan", () => {
  const values = (
    over: Partial<EmployeeFormValues> = {},
  ): EmployeeFormValues => ({
    firstName: "Иван",
    lastName: "Петров",
    position: "Месар",
    locationIds: [],
    giveAccess: false,
    email: "",
    role: ORG_ROLE.EMPLOYEE,
    ...over,
  });
  const sameAs = (e: EmployeeResponse): Partial<EmployeeFormValues> => ({
    firstName: e.firstName,
    lastName: e.lastName,
    email: e.email ?? "",
    role: e.role,
  });
  const draft = (over: Partial<EmployeeResponse> = {}) =>
    employee({
      status: "draft",
      email: null,
      firstName: "Иван",
      lastName: "Петров",
      position: "Месар",
      ...over,
    });

  it("plans nothing when nothing changed", () => {
    expect(resolveEmployeeSavePlan(draft(), values())).toEqual({
      profile: null,
      role: null,
      invite: null,
    });
  });

  it("sends only the position for an active employee", () => {
    const e = employee({ status: "active", position: null });
    expect(resolveEmployeeSavePlan(e, values(sameAs(e)))).toEqual({
      profile: { position: "Месар" },
      role: null,
      invite: null,
    });
  });

  it("never puts email, name or role in the profile of an active employee", () => {
    const e = employee({ status: "active", position: "Месар" });
    const plan = resolveEmployeeSavePlan(
      e,
      values({
        firstName: "Нов",
        lastName: "Нова",
        email: "new@example.test",
        role: ORG_ROLE.ADMIN,
      }),
    );
    expect(plan.profile).toBeNull();
    expect(plan.role).toBe(ORG_ROLE.ADMIN);
  });

  it("sends a role change for an active employee through the role endpoint", () => {
    const e = employee({ status: "active", position: "Месар" });
    expect(
      resolveEmployeeSavePlan(e, values({ ...sameAs(e), role: ORG_ROLE.ADMIN }))
        .role,
    ).toBe(ORG_ROLE.ADMIN);
  });

  it("gives a draft access with the email and role in the invite, not the profile", () => {
    expect(
      resolveEmployeeSavePlan(
        draft(),
        values({ giveAccess: true, email: "i@shop.bg", role: ORG_ROLE.ADMIN }),
      ),
    ).toEqual({
      profile: null,
      role: null,
      invite: { email: "i@shop.bg", role: ORG_ROLE.ADMIN },
    });
  });

  it("never sends email or role for a draft with access off", () => {
    const plan = resolveEmployeeSavePlan(
      draft(),
      values({
        firstName: "Нов",
        email: "i@shop.bg",
        role: ORG_ROLE.ADMIN,
      }),
    );
    expect(plan).toEqual({
      profile: { firstName: "Нов" },
      role: null,
      invite: null,
    });
  });

  it("clears a position with null", () => {
    expect(
      resolveEmployeeSavePlan(draft(), values({ position: "  " })).profile,
    ).toEqual({ position: null });
  });

  it("treats a blank position on someone without one as unchanged", () => {
    const e = draft({ position: null });
    expect(resolveEmployeeSavePlan(e, values({ position: " " })).profile).toBe(
      null,
    );
  });

  it("keeps email and role in the profile for an invited employee", () => {
    const e = employee({
      status: "invited",
      email: "old@shop.bg",
      firstName: "Иван",
      lastName: "Петров",
      position: "Месар",
    });
    const plan = resolveEmployeeSavePlan(
      e,
      values({ giveAccess: true, email: "new@shop.bg", role: ORG_ROLE.ADMIN }),
    );
    expect(plan.profile).toEqual({
      email: "new@shop.bg",
      role: ORG_ROLE.ADMIN,
    });
    expect(plan.role).toBeNull();
    expect(plan.invite).toBeNull();
  });

  it("plans only the position for an invited employee when just that changed", () => {
    const e = employee({
      status: "invited",
      email: "old@shop.bg",
      firstName: "Иван",
      lastName: "Петров",
      position: null,
    });
    expect(
      resolveEmployeeSavePlan(
        e,
        values({ ...sameAs(e), giveAccess: true, position: "Месар" }),
      ).profile,
    ).toEqual({ position: "Месар" });
  });
});

describe("resolveEmployeeSaveSteps", () => {
  it("runs profile, role, invite, then locations", () => {
    expect(
      resolveEmployeeSaveSteps(
        {
          profile: { position: "Месар" },
          role: ORG_ROLE.ADMIN,
          invite: { email: "i@shop.bg", role: ORG_ROLE.ADMIN },
        },
        true,
      ),
    ).toEqual(["profile", "role", "invite", "locations"]);
  });

  it("saves locations after the invite when a draft becomes an admin", () => {
    const draft = employee({ status: "draft", email: null });
    const plan = resolveEmployeeSavePlan(draft, {
      firstName: draft.firstName,
      lastName: draft.lastName,
      position: "",
      locationIds: [],
      giveAccess: true,
      email: "i@shop.bg",
      role: ORG_ROLE.ADMIN,
    });
    expect(resolveEmployeeSaveSteps(plan, true)).toEqual([
      "invite",
      "locations",
    ]);
  });

  it("plans nothing when nothing changed", () => {
    expect(
      resolveEmployeeSaveSteps(
        { profile: null, role: null, invite: null },
        false,
      ),
    ).toEqual([]);
  });
});

describe("employee presentation helpers", () => {
  it("subtitles with position and email, whichever exist", () => {
    expect(
      employeeSubtitle(employee({ position: "Месар", email: "i@shop.bg" })),
    ).toBe("Месар · i@shop.bg");
    expect(employeeSubtitle(employee({ position: null, email: null }))).toBe(
      "",
    );
  });

  it("names someone with no name or email as empty, and gives '?' initials", () => {
    const nobody = employee({ firstName: "", lastName: "", email: null });
    expect(displayName(nobody)).toBe("");
    expect(initials(nobody)).toBe("?");
  });

  it("treats only draft as no app access", () => {
    expect(
      (["draft", "invited", "active"] as const).map((status) =>
        hasAppAccess(employee({ status })),
      ),
    ).toEqual([false, true, true]);
  });
});

describe("buildEmployeeFormSchema", () => {
  const base = {
    firstName: "Иван",
    lastName: "Петров",
    position: "",
    locationIds: [] as string[],
    giveAccess: false,
    email: "",
    role: "" as const,
  };

  const parse = (
    over: Partial<Record<keyof typeof base, unknown>> = {},
    multipleLocationsEnabled = true,
  ) =>
    buildEmployeeFormSchema((key) => key, multipleLocationsEnabled).safeParse({
      ...base,
      ...over,
    });

  const issues = (result: ReturnType<typeof parse>) =>
    result.success
      ? []
      : result.error.issues.map((issue) => [issue.path[0], issue.message]);

  it("needs no email or role without access, and forces the employee role", () => {
    const result = parse({
      role: ORG_ROLE.ADMIN,
      locationIds: ["7d4f8a52-3c1b-4e2a-9f6d-2b8c1e0a5f31"],
    });

    expect(result.success && result.data.role).toBe(ORG_ROLE.EMPLOYEE);
  });

  it("requires an email when access is switched on", () => {
    expect(issues(parse({ giveAccess: true, role: ORG_ROLE.ADMIN }))).toEqual([
      ["email", "validation.emailRequired"],
    ]);
  });

  it("rejects an invalid email when access is switched on", () => {
    expect(
      issues(
        parse({
          giveAccess: true,
          email: "not-an-email",
          role: ORG_ROLE.ADMIN,
        }),
      ),
    ).toEqual([["email", "validation.emailInvalid"]]);
  });

  it("requires locations for an employee with access when several locations are enabled", () => {
    expect(
      issues(
        parse({
          giveAccess: true,
          email: "i@shop.bg",
          role: ORG_ROLE.EMPLOYEE,
        }),
      ),
    ).toEqual([["locationIds", "validation.locationsRequired"]]);
  });

  it("needs no locations for an admin with access", () => {
    const result = parse({
      giveAccess: true,
      email: "i@shop.bg",
      role: ORG_ROLE.ADMIN,
    });

    expect(result.success && result.data.role).toBe(ORG_ROLE.ADMIN);
  });
});

describe("filterEmployees", () => {
  const staff = [
    employee({ id: "a", firstName: "Иван", lastName: "Петров" }),
    employee({ id: "b", firstName: "Emil", lastName: "Employee" }),
    employee({
      id: "c",
      firstName: "",
      lastName: "",
      email: "nina@example.test",
    }),
  ];

  it("matches part of the shown name in any case, Cyrillic and email-only names included", () => {
    expect(filterEmployees(staff, " ПЕТ ").map((e) => e.id)).toEqual(["a"]);
    expect(filterEmployees(staff, "emil").map((e) => e.id)).toEqual(["b"]);
    expect(filterEmployees(staff, "nina@").map((e) => e.id)).toEqual(["c"]);
  });

  it("keeps everyone for a blank query", () => {
    expect(filterEmployees(staff, "  ")).toBe(staff);
  });
});
