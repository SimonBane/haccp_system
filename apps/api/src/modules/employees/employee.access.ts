import { API_ERROR_CODE } from "@haccp/shared";
import type { DbClient } from "../../core/db/client.js";
import { ConflictError } from "../../core/errors/app-errors.js";
import { userRepository } from "../users/user.repository.js";
import { userService } from "../users/user.service.js";
import type { EmployeeDetail } from "./employee.mapper.js";
import { employeeRepository } from "./employee.repository.js";

function emailExistsError(): ConflictError {
  return new ConflictError("An employee with this email already exists", {
    code: API_ERROR_CODE.EMPLOYEE_EMAIL_EXISTS,
  });
}

/** Gives the employee's user an email, or re-points a never-signed-in placeholder at the user who already owns it. */
export async function assignEmployeeEmail(
  tx: DbClient,
  params: { organizationId: string; detail: EmployeeDetail; email: string },
): Promise<EmployeeDetail> {
  const { organizationId, detail, email } = params;
  const existing = await userRepository.findByEmail(tx, email);

  if (!existing || existing.id === detail.user.id) {
    const user = await userService.updateProfile(tx, detail.user.id, { email });
    return { ...detail, user: user ?? detail.user };
  }

  const isPlaceholder =
    detail.user.email === null && detail.user.clerkUserId === null;

  if (
    !isPlaceholder ||
    (await employeeRepository.existsByOrganizationAndUser(
      tx,
      organizationId,
      existing.id,
    ))
  ) {
    throw emailExistsError();
  }

  await employeeRepository.updateByIdAndOrganization(
    tx,
    organizationId,
    detail.membership.id,
    { userId: existing.id },
  );
  await userRepository.deleteById(tx, detail.user.id);

  return {
    ...detail,
    membership: { ...detail.membership, userId: existing.id },
    user: existing,
  };
}
