"use client";

import { useAuth, useUser } from "@clerk/nextjs";
import {
  createEmployeeSchema,
  employeeResponseSchema,
  inviteEmployeeSchema,
  updateEmployeeLocationsSchema,
  updateEmployeeProfileSchema,
  updateEmployeeRoleSchema,
  type CreateEmployeeInput,
  type EmployeeResponse,
  type InviteEmployeeInput,
  type UpdateEmployeeLocationsInput,
  type UpdateEmployeeProfileInput,
  type UpdateEmployeeRoleInput,
} from "@haccp/shared";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useTenant } from "@/features/tenant/tenant-provider";
import { useAuthenticatedFetch } from "@/lib/api/client";
import { markChanged } from "@/lib/api/last-change";
import { queryKeys } from "@/lib/api/query-keys";

export function useEmployeesMutations() {
  const { organization } = useTenant();
  const { fetchJson, fetchVoid } = useAuthenticatedFetch();
  const queryClient = useQueryClient();
  const { userId: clerkUserId } = useAuth();
  const { user } = useUser();

  const invalidateEmployees = () => {
    markChanged(queryClient, queryKeys.employees(organization.id));
    void queryClient.invalidateQueries({
      queryKey: queryKeys.employees(organization.id),
    });
  };

  const reloadClerkUserIfSelf = async (employee: EmployeeResponse) => {
    if (
      employee.user.clerkUserId &&
      employee.user.clerkUserId === clerkUserId &&
      user
    ) {
      await user.reload();
    }
  };

  const create = useMutation({
    mutationFn: async (input: CreateEmployeeInput) => {
      const payload = createEmployeeSchema.parse(input);
      return fetchJson("/employees", employeeResponseSchema, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
    },
    onSuccess: invalidateEmployees,
  });

  const updateRole = useMutation({
    mutationFn: async ({
      id,
      input,
    }: {
      id: string;
      input: UpdateEmployeeRoleInput;
    }) => {
      const payload = updateEmployeeRoleSchema.parse(input);
      return fetchJson(`/employees/${id}/role`, employeeResponseSchema, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
    },
    onSuccess: async (employee) => {
      invalidateEmployees();
      await reloadClerkUserIfSelf(employee);
    },
  });

  const updateLocations = useMutation({
    mutationFn: async ({
      id,
      input,
    }: {
      id: string;
      input: UpdateEmployeeLocationsInput;
    }) => {
      const payload = updateEmployeeLocationsSchema.parse(input);
      return fetchJson(`/employees/${id}/locations`, employeeResponseSchema, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
    },
    onSuccess: invalidateEmployees,
  });

  const updateProfile = useMutation({
    mutationFn: async ({
      id,
      input,
    }: {
      id: string;
      input: UpdateEmployeeProfileInput;
    }) => {
      const payload = updateEmployeeProfileSchema.parse(input);
      return fetchJson(`/employees/${id}/profile`, employeeResponseSchema, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
    },
    onSuccess: invalidateEmployees,
  });

  const invite = useMutation({
    mutationFn: async ({
      id,
      input,
    }: {
      id: string;
      input?: InviteEmployeeInput;
    }) => {
      if (!input) {
        return fetchJson(`/employees/${id}/invite`, employeeResponseSchema, {
          method: "POST",
        });
      }

      const payload = inviteEmployeeSchema.parse(input);
      return fetchJson(`/employees/${id}/invite`, employeeResponseSchema, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
    },
    onSuccess: invalidateEmployees,
  });

  const revokeInvitation = useMutation({
    mutationFn: async (id: string) => {
      return fetchJson(`/employees/${id}/invitation`, employeeResponseSchema, {
        method: "DELETE",
      });
    },
    onSuccess: invalidateEmployees,
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      await fetchVoid(`/employees/${id}`, {
        method: "DELETE",
      });
    },
    onSuccess: invalidateEmployees,
  });

  return {
    create,
    updateRole,
    updateLocations,
    updateProfile,
    invite,
    revokeInvitation,
    remove,
  };
}
