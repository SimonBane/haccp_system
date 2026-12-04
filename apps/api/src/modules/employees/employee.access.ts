import { API_ERROR_CODE, normalizeEmail } from "@haccp/shared";
import type { DbClient } from "../../core/db/client.js";
import type { User } from "../../core/db/schema/users.js";
import { ConflictError, InternalError } from "../../core/errors/app-errors.js";
import { userRepository } from "../users/user.repository.js";
import { userService } from "../users/user.service.js";
import type { EmployeeDetail } from "./employee.mapper.js";
import { employeeRepository } from "./employee.repository.js";

function emailExistsError(): ConflictError {
  return new ConflictError("An employee with this email already exists", {
    code: API_ERROR_CODE.EMPLOYEE_EMAIL_EXISTS,
  });
}

// User rows are shared across tenants, so only a row nobody else can reach may be rewritten.
async function isExclusiveUser(
  tx: DbClient,
  detail: EmployeeDetail,
): Promise<boolean> {
  return (
    detail.user.clerkUserId === null &&
    !(await employeeRepository.existsOtherMembershipForUser(
      tx,
      detail.user.id,
      detail.membership.id,
    ))
  );
}

async function repointMembership(
  tx: DbClient,
  organizationId: string,
  detail: EmployeeDetail,
  user: User,
): Promise<EmployeeDetail> {
  const membership = await employeeRepository.repointUserByIdAndOrganization(
    tx,
    organizationId,
    detail.membership.id,
    detail.user.id,
    user.id,
  );

  if (!membership) {
    throw new ConflictError(
      "The employee was changed or removed meanwhile; reload and try again",
    );
  }

  return { ...detail, membership, user };
}

/** Gives the employee's user an email without touching a user row another membership shares. */
export async function assignEmployeeEmail(
  tx: DbClient,
  params: { organizationId: string; detail: EmployeeDetail; email: string },
): Promise<EmployeeDetail> {
  const { organizationId, detail, email } = params;
  const existing = await userRepository.findByEmail(tx, email);
  const exclusive = await isExclusiveUser(tx, detail);

  if (!existing || existing.id === detail.user.id) {
    if (exclusive) {
      const user = await userService.updateProfile(tx, detail.user.id, {
        email,
      });
      return { ...detail, user: user ?? detail.user };
    }

    if (existing) {
      return detail;
    }

    const user = await userRepository.insert(tx, {
      email: normalizeEmail(email),
      firstName: detail.user.firstName,
      lastName: detail.user.lastName,
      clerkUserId: null,
      imageUrl: "",
      hasImage: false,
    });

    if (!user) {
      throw new InternalError("Failed to create user");
    }

    return repointMembership(tx, organizationId, detail, user);
  }

  if (
    !exclusive ||
    (await employeeRepository.existsByOrganizationAndUser(
      tx,
      organizationId,
      existing.id,
    ))
  ) {
    throw emailExistsError();
  }

  const next = await repointMembership(tx, organizationId, detail, existing);
  await userRepository.deleteById(tx, detail.user.id);

  return next;
}
