import {
  normalizeEmail,
  normalizeOrgRole,
  requiresLocationAssignments,
  type EmployeeResponse,
  type InviteEmployeeInput,
  type OrgRole,
  type UpdateEmployeeProfileInput,
  normalizeName,
} from "@haccp/shared";
import type { EmployeeFormValues } from "@/features/employees/employee-form";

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
