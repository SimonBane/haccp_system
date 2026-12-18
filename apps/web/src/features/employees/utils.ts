import {
  needsLocationSelection,
  normalizeEmail,
  normalizeOrgRole,
  ORG_ROLE,
  requiresLocationAssignments,
  type EmployeeResponse,
  type InviteEmployeeInput,
  type OrgRole,
  type UpdateEmployeeProfileInput,
  normalizeName,
} from "@haccp/shared";
import { z } from "zod";

type EmployeeRole = typeof ORG_ROLE.ADMIN | typeof ORG_ROLE.EMPLOYEE;

export type EmployeeFormInput = {
  firstName: string;
  lastName: string;
  position: string;
  locationIds: string[];
  giveAccess: boolean;
  email: string;
  role: EmployeeRole | "";
};

export type EmployeeFormValues = {
  firstName: string;
  lastName: string;
  position: string;
  locationIds: string[];
  giveAccess: boolean;
  email: string;
  role: EmployeeRole;
};

export type EmployeeFormMessage =
  | "validation.firstNameRequired"
  | "validation.lastNameRequired"
  | "validation.emailRequired"
  | "validation.emailInvalid"
  | "validation.roleRequired"
  | "validation.locationsRequired";

export function buildEmployeeFormSchema(
  t: (key: EmployeeFormMessage) => string,
  multipleLocationsEnabled: boolean,
) {
  return z
    .object({
      firstName: z
        .string()
        .trim()
        .min(1, t("validation.firstNameRequired"))
        .max(100),
      lastName: z
        .string()
        .trim()
        .min(1, t("validation.lastNameRequired"))
        .max(100),
      position: z.string().trim().max(100),
      locationIds: z.array(z.uuid()),
      giveAccess: z.boolean(),
      email: z.string().trim().max(256),
      role: z.enum(["", ORG_ROLE.ADMIN, ORG_ROLE.EMPLOYEE] as const),
    })
    .check((ctx) => {
      const { giveAccess, email, role } = ctx.value;

      if (giveAccess) {
        if (email === "") {
          ctx.issues.push({
            code: "custom",
            path: ["email"],
            message: t("validation.emailRequired"),
            input: email,
          });
        } else if (!z.email().safeParse(email).success) {
          ctx.issues.push({
            code: "custom",
            path: ["email"],
            message: t("validation.emailInvalid"),
            input: email,
          });
        }

        if (role === "") {
          ctx.issues.push({
            code: "custom",
            path: ["role"],
            message: t("validation.roleRequired"),
            input: role,
          });
        }
      }

      // Same predicate as the API; waived for single-location orgs (assignment filled in on submit).
      if (
        needsLocationSelection({
          locationIds: ctx.value.locationIds,
          role: giveAccess ? role : ORG_ROLE.EMPLOYEE,
          multipleLocationsEnabled,
        })
      ) {
        ctx.issues.push({
          code: "custom",
          path: ["locationIds"],
          message: t("validation.locationsRequired"),
          input: ctx.value.locationIds,
        });
      }
    })
    .transform((value): EmployeeFormValues => ({
      ...value,
      role:
        value.giveAccess && value.role !== "" ? value.role : ORG_ROLE.EMPLOYEE,
    }));
}

export type EmployeeInviteMetadataValues = {
  email: string;
  firstName: string;
  lastName: string;
  role: string;
};

export function displayName(employee: EmployeeResponse): string {
  const parts = [employee.firstName, employee.lastName].filter(Boolean);
  return parts.length > 0 ? parts.join(" ") : (employee.email ?? "");
}

/** Matches the name shown in the list anywhere, ignoring case and the spaces around the query. */
export function filterEmployees(
  employees: EmployeeResponse[],
  query: string,
): EmployeeResponse[] {
  const needle = query.trim().toLocaleLowerCase();
  if (!needle) return employees;
  return employees.filter((employee) =>
    displayName(employee).toLocaleLowerCase().includes(needle),
  );
}

export function employeeSubtitle(employee: EmployeeResponse): string {
  return [employee.position, employee.email].filter(Boolean).join(" · ");
}

export function hasAppAccess(employee: EmployeeResponse): boolean {
  return employee.status !== "draft";
}

export function initials(employee: EmployeeResponse): string {
  const name = displayName(employee);
  const parts = name.trim().split(/\s+/).filter(Boolean);

  if (parts.length === 0) {
    return "?";
  }

  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }

  return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
}

export function statusVariant(
  status: EmployeeResponse["status"],
): "default" | "secondary" | "outline" {
  switch (status) {
    case "active":
      return "default";
    case "invited":
      return "secondary";
    case "draft":
      return "outline";
    default:
      return "outline";
  }
}

export function hasInviteMetadataChanges(
  employee: EmployeeResponse,
  values: EmployeeInviteMetadataValues,
): boolean {
  if (normalizeEmail(values.email) !== normalizeEmail(employee.email ?? "")) {
    return true;
  }

  if (normalizeName(values.firstName) !== normalizeName(employee.firstName)) {
    return true;
  }

  if (normalizeName(values.lastName) !== normalizeName(employee.lastName)) {
    return true;
  }

  if (normalizeOrgRole(values.role) !== normalizeOrgRole(employee.role)) {
    return true;
  }

  return false;
}

export function resolveEmployeeLocationIds(
  locationIds: string[],
  options: {
    role: string;
    multipleLocationsEnabled: boolean;
    defaultLocationId: string;
  },
): string[] {
  if (!requiresLocationAssignments(options.role)) {
    return [];
  }

  if (options.multipleLocationsEnabled) {
    return locationIds;
  }

  return locationIds.length > 0 ? locationIds : [options.defaultLocationId];
}

export function sameLocationIds(a: string[], b: string[]): boolean {
  if (a.length !== b.length) {
    return false;
  }

  const set = new Set(a);
  return b.every((id) => set.has(id));
}

export type EmployeeSavePlan = {
  profile: UpdateEmployeeProfileInput | null;
  role: OrgRole | null;
  invite: InviteEmployeeInput | null;
};

export function resolveEmployeeSavePlan(
  employee: EmployeeResponse,
  values: EmployeeFormValues,
): EmployeeSavePlan {
  const role = normalizeOrgRole(values.role);
  const roleChanged = role !== normalizeOrgRole(employee.role);
  const position = values.position.trim() || null;
  const profile: UpdateEmployeeProfileInput = {};

  if (position !== (employee.position ?? null)) {
    profile.position = position;
  }

  // The API rejects email, name and role in the profile of an active employee.
  if (employee.status === "active") {
    return {
      profile: hasKeys(profile) ? profile : null,
      role: roleChanged ? role : null,
      invite: null,
    };
  }

  if (normalizeName(values.firstName) !== normalizeName(employee.firstName)) {
    profile.firstName = values.firstName;
  }

  if (normalizeName(values.lastName) !== normalizeName(employee.lastName)) {
    profile.lastName = values.lastName;
  }

  if (employee.status === "invited") {
    if (normalizeEmail(values.email) !== normalizeEmail(employee.email ?? "")) {
      profile.email = values.email;
    }

    if (roleChanged) {
      profile.role = role;
    }
  }

  return {
    profile: hasKeys(profile) ? profile : null,
    role: null,
    invite:
      employee.status === "draft" && values.giveAccess
        ? { email: values.email, role }
        : null,
  };
}

function hasKeys(input: object): boolean {
  return Object.keys(input).length > 0;
}

export type EmployeeSaveStep = "profile" | "role" | "invite" | "locations";

// Invite precedes locations: it changes a draft's stored role, which the locations endpoint validates against.
export function resolveEmployeeSaveSteps(
  plan: EmployeeSavePlan,
  locationsChanged: boolean,
): EmployeeSaveStep[] {
  const steps: EmployeeSaveStep[] = [];
  if (plan.profile) steps.push("profile");
  if (plan.role) steps.push("role");
  if (plan.invite) steps.push("invite");
  if (locationsChanged) steps.push("locations");
  return steps;
}
