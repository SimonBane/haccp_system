"use client";

import type { EmployeeResponse } from "@haccp/shared";
import { PlusIcon, Trash2Icon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";
import { ApiQueryError } from "@/components/api-query-error";
import {
  MobileHeaderAddAction,
  PageHeader,
} from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import { ResponsiveAlertDialog } from "@/components/ui/responsive-alert-dialog";
import { SearchInput } from "@/components/ui/search-input";
import { Spinner } from "@/components/ui/spinner";
import { EmployeesData } from "@/features/employees/data-table/data";
import { EmployeeForm } from "@/features/employees/employee-form";
import { useEmployeesMutations } from "@/features/employees/hooks/use-employees-mutations";
import { useEmployeesQuery } from "@/features/employees/hooks/use-employees-query";
import {
  displayName,
  type EmployeeFormValues,
  filterEmployees,
  resolveEmployeeLocationIds,
  resolveEmployeeSavePlan,
  resolveEmployeeSaveSteps,
  sameLocationIds,
} from "@/features/employees/utils";
import { useTenant } from "@/features/tenant/tenant-provider";
import { useIsMobile } from "@/hooks/use-mobile";

type EmployeesManagerProps = {
  initialItems: EmployeeResponse[];
};

export function EmployeesManager({ initialItems }: EmployeesManagerProps) {
  const t = useTranslations("EmployeesPage");
  const isMobile = useIsMobile();
  const { organization, locations: tenantLocations, locationId } = useTenant();
  const multipleLocationsEnabled = organization.multipleLocationsEnabled;
  const defaultLocationId =
    tenantLocations.find((location) => location.isDefault)?.id ?? locationId;
  const {
    data: items = [],
    isLoading,
    isError,
    error,
    refetch,
  } = useEmployeesQuery({
    initialData: initialItems,
  });
  const {
    create,
    updateRole,
    updateLocations,
    updateProfile,
    invite,
    revokeInvitation,
    remove,
  } = useEmployeesMutations();

  const [formOpen, setFormOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] =
    useState<EmployeeResponse | null>(null);
  const [initialGiveAccess, setInitialGiveAccess] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<EmployeeResponse | null>(
    null,
  );
  const [isDeleting, setIsDeleting] = useState(false);
  const [query, setQuery] = useState("");
  const visibleItems = useMemo(
    () => filterEmployees(items, query),
    [items, query],
  );

  const openCreateForm = useCallback(() => {
    setEditingEmployee(null);
    setInitialGiveAccess(false);
    setFormOpen(true);
    setDeleteTarget(null);
  }, []);

  const openEditForm = useCallback((employee: EmployeeResponse) => {
    setEditingEmployee(employee);
    setInitialGiveAccess(false);
    setFormOpen(true);
    setDeleteTarget(null);
  }, []);

  const handleDelete = useCallback((employee: EmployeeResponse) => {
    setIsDeleting(false);
    setDeleteTarget(employee);
  }, []);

  const handleInvite = useCallback(
    async (employee: EmployeeResponse) => {
      if (!employee.email) {
        setEditingEmployee(employee);
        setInitialGiveAccess(true);
        setFormOpen(true);
        setDeleteTarget(null);
        return;
      }

      try {
        await invite.mutateAsync({ id: employee.id });
        toast.success(t("toast.inviteSuccess"));
      } catch {
        // The mutation cache owns the user-facing error.
      }
    },
    [invite, t],
  );

  const handleRevokeInvitation = useCallback(
    async (employee: EmployeeResponse) => {
      try {
        await revokeInvitation.mutateAsync(employee.id);
        toast.success(t("toast.revokeSuccess"));
      } catch {
        // The mutation cache owns the user-facing error.
      }
    },
    [revokeInvitation, t],
  );

  const handleSave = useCallback(
    async (values: EmployeeFormValues): Promise<boolean> => {
      const locationIds = resolveEmployeeLocationIds(values.locationIds, {
        role: values.role,
        multipleLocationsEnabled,
        defaultLocationId,
      });

      try {
        if (editingEmployee) {
          const plan = resolveEmployeeSavePlan(editingEmployee, values);
          const locationsChanged = !sameLocationIds(
            locationIds,
            editingEmployee.locationIds,
          );

          const steps = resolveEmployeeSaveSteps(plan, locationsChanged);

          if (steps.length === 0) {
            return true;
          }

          for (const step of steps) {
            if (step === "profile" && plan.profile) {
              await updateProfile.mutateAsync({
                id: editingEmployee.id,
                input: plan.profile,
              });
            } else if (step === "role" && plan.role) {
              await updateRole.mutateAsync({
                id: editingEmployee.id,
                input: { role: plan.role },
              });
            } else if (step === "invite" && plan.invite) {
              await invite.mutateAsync({
                id: editingEmployee.id,
                input: plan.invite,
              });
            } else if (step === "locations") {
              await updateLocations.mutateAsync({
                id: editingEmployee.id,
                input: { locationIds },
              });
            }
          }

          // The API reissues an invitation only when these change.
          const invitedReissue =
            editingEmployee.status === "invited" &&
            plan.profile !== null &&
            ("email" in plan.profile ||
              "firstName" in plan.profile ||
              "lastName" in plan.profile ||
              "role" in plan.profile);

          toast.success(
            plan.invite
              ? t("toast.inviteSuccess")
              : invitedReissue
                ? t("toast.updateResendSuccess")
                : t("toast.updateSuccess"),
          );
        } else {
          await create.mutateAsync({
            firstName: values.firstName,
            lastName: values.lastName,
            position: values.position.trim() || undefined,
            role: values.role,
            locationIds,
            ...(values.giveAccess
              ? { email: values.email, inviteNow: true }
              : {}),
          });
          toast.success(
            values.giveAccess
              ? t("toast.createInviteSuccess")
              : t("toast.createSuccess"),
          );
        }

        return true;
      } catch {
        return false;
      }
    },
    [
      create,
      defaultLocationId,
      editingEmployee,
      invite,
      multipleLocationsEnabled,
      t,
      updateLocations,
      updateProfile,
      updateRole,
    ],
  );

  const confirmDelete = useCallback(async () => {
    if (!deleteTarget) {
      return;
    }

    setIsDeleting(true);

    try {
      await remove.mutateAsync(deleteTarget.id);
      toast.success(t("toast.deleteSuccess"));
      setDeleteTarget(null);
    } catch {
      // The mutation cache owns the user-facing error.
    } finally {
      setIsDeleting(false);
    }
  }, [deleteTarget, remove, t]);

  const hasEmployees = !isLoading && !isError && items.length > 0;
  const search = (
    <SearchInput
      value={query}
      onSearch={setQuery}
      placeholder={t("searchPlaceholder")}
      aria-label={t("searchPlaceholder")}
      className="h-(--control-h) w-full bg-card"
    />
  );
  const desktopToolbar = (
    <>
      {/* A narrow page drops the search to its own row first, then shrinks Add to its icon. */}
      {hasEmployees ? (
        <div className="hidden w-[250px] @2xl/page:block">{search}</div>
      ) : null}
      <Button
        type="button"
        className="hidden @xl/page:inline-flex"
        onClick={openCreateForm}
      >
        <PlusIcon data-icon="inline-start" />
        {t("add")}
      </Button>
      <Button
        type="button"
        size="icon"
        className="@xl/page:hidden"
        aria-label={t("add")}
        onClick={openCreateForm}
      >
        <PlusIcon />
      </Button>
    </>
  );

  return (
    <div className="@container/page flex min-h-0 flex-1 flex-col gap-6">
      <MobileHeaderAddAction label={t("add")} onClick={openCreateForm} />

      <PageHeader
        title={t("title")}
        className="items-end"
        description={t("description")}
        // Hidden before the header gets crowded enough to wrap it.
        descriptionClassName="hidden @4xl/page:block"
        actions={isMobile ? null : desktopToolbar}
      />

      {hasEmployees ? <div className="@2xl/page:hidden">{search}</div> : null}

      {isLoading ? (
        <div className="flex items-center justify-center py-24">
          <Spinner className="size-8" />
        </div>
      ) : isError ? (
        <ApiQueryError error={error} onRetry={() => void refetch()} />
      ) : (
        <EmployeesData
          items={visibleItems}
          searching={query.trim() !== ""}
          onAdd={openCreateForm}
          onEdit={openEditForm}
          onInvite={handleInvite}
          onRevokeInvitation={handleRevokeInvitation}
          onDelete={handleDelete}
        />
      )}

      <EmployeeForm
        open={formOpen}
        onOpenChange={setFormOpen}
        employee={editingEmployee}
        locations={tenantLocations}
        initialGiveAccess={initialGiveAccess}
        onSave={handleSave}
      />

      <ResponsiveAlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open && !isDeleting) setDeleteTarget(null);
        }}
        title={t("deleteDialog.title")}
        description={
          deleteTarget
            ? t("deleteDialog.confirm", { name: displayName(deleteTarget) })
            : t("deleteDialog.fallback")
        }
        cancelLabel={t("deleteDialog.cancel")}
        cancelDisabled={isDeleting}
        confirmLabel={t("deleteDialog.confirmAction")}
        confirmIcon={<Trash2Icon data-icon="inline-start" />}
        isLoading={isDeleting}
        onConfirm={confirmDelete}
      />
    </div>
  );
}
