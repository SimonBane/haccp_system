"use client";

import {
  ORG_ROLE,
  requiresLocationAssignments,
  type EmployeeResponse,
  type LocationResponse,
  needsLocationSelection,
} from "@haccp/shared";
import { useAuth } from "@clerk/nextjs";
import { zodResolver } from "@hookform/resolvers/zod";
import { useZodErrorMap } from "@/lib/forms/zod-error-map";
import { SaveIcon, SendIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Controller, useForm, useFormState, useWatch } from "react-hook-form";
import { z } from "zod";
import { Button } from "@/components/ui/button";
import { ResponsiveFormDialog } from "@/components/ui/responsive-form-dialog";
import { DialogFooter } from "@/components/ui/dialog";
import { ResponsiveAlertDialog } from "@/components/ui/responsive-alert-dialog";
import {
  REQUIRED_LABEL_CLASS,
  Field,
  FieldContent,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { LocationMultiSelect } from "@/features/employees/location-multi-select";
import {
  hasInviteMetadataChanges,
  resolveEmployeeLocationIds,
} from "@/features/employees/utils";
import { useTenant } from "@/features/tenant/tenant-provider";

type EmployeeFormProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  employee?: EmployeeResponse | null;
  locations: LocationResponse[];
  initialGiveAccess?: boolean;
  onSave: (values: EmployeeFormValues) => Promise<boolean>;
};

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

const EMPLOYEE_FORM_ID = "employee-form";

export function EmployeeForm({
  open,
  onOpenChange,
  employee,
  locations,
  initialGiveAccess,
  onSave,
}: EmployeeFormProps) {
  const t = useTranslations("EmployeesPage");
  const { userId: clerkUserId } = useAuth();
  const { organization, locations: tenantLocations, locationId } = useTenant();
  const multipleLocationsEnabled = organization.multipleLocationsEnabled;
  const defaultLocationId = useMemo(() => {
    const defaultLocation = tenantLocations.find(
      (location) => location.isDefault,
    );
    return defaultLocation?.id ?? locationId;
  }, [tenantLocations, locationId]);
  const isEditing = Boolean(employee);
  const isActive = employee?.status === "active";
  // Only new and draft staff choose; invited and active ones already have access.
  const hasAccessSwitch = !employee || employee.status === "draft";
  const startsWithAccess = hasAccessSwitch
    ? (initialGiveAccess ?? false)
    : true;
  // Do not autofocus: an active member's email is disabled, so the keyboard would cover a dead field.
  const emailRef = useRef<HTMLInputElement | null>(null);
  const isEditingSelf =
    Boolean(employee?.user.clerkUserId) &&
    employee?.user.clerkUserId === clerkUserId;
  const isRoleLocked = isEditingSelf;
  const [isSaving, setIsSaving] = useState(false);
  const [resendConfirmOpen, setResendConfirmOpen] = useState(false);
  const [pendingValues, setPendingValues] = useState<EmployeeFormValues | null>(
    null,
  );
  const [isResending, setIsResending] = useState(false);

  const roleItems = useMemo(
    () => [
      { label: t("roles.member"), value: ORG_ROLE.EMPLOYEE },
      { label: t("roles.admin"), value: ORG_ROLE.ADMIN },
    ],
    [t],
  );

  const employeeFormSchema = useMemo(
    () =>
      z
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
            value.giveAccess && value.role !== ""
              ? value.role
              : ORG_ROLE.EMPLOYEE,
        })),
    [multipleLocationsEnabled, t],
  );

  const resolveLocationIds = useCallback(
    (role: string, locationIds: string[] | undefined) =>
      resolveEmployeeLocationIds(locationIds ?? [], {
        role,
        multipleLocationsEnabled,
        defaultLocationId,
      }),
    [defaultLocationId, multipleLocationsEnabled],
  );

  const zodErrorMap = useZodErrorMap();

  const initialValues = useCallback(
    (): EmployeeFormInput => ({
      firstName: employee?.firstName ?? "",
      lastName: employee?.lastName ?? "",
      position: employee?.position ?? "",
      locationIds: resolveLocationIds(
        employee?.role ?? "",
        employee?.locationIds,
      ),
      giveAccess: startsWithAccess,
      email: employee?.email ?? "",
      role: employee?.role ?? "",
    }),
    [employee, resolveLocationIds, startsWithAccess],
  );

  const form = useForm<EmployeeFormInput, unknown, EmployeeFormValues>({
    resolver: zodResolver(employeeFormSchema, { error: zodErrorMap }),
    defaultValues: initialValues(),
  });

  useEffect(() => {
    if (open) {
      form.reset(initialValues());
    }
  }, [open, form, initialValues]);

  const handleDialogOpenChange = (nextOpen: boolean) => {
    if (!nextOpen) {
      setIsSaving(false);
      setResendConfirmOpen(false);
      setPendingValues(null);
      setIsResending(false);
    }
    onOpenChange(nextOpen);
  };

  const { isDirty } = useFormState({ control: form.control });
  const giveAccess = useWatch({ control: form.control, name: "giveAccess" });
  const selectedRole = useWatch({ control: form.control, name: "role" });
  // A draft opened to give access has nothing dirty yet but still has an invite to send.
  const hasChanges = !employee || isDirty || (hasAccessSwitch && giveAccess);
  const effectiveRole = giveAccess ? selectedRole : ORG_ROLE.EMPLOYEE;
  const showLocationPicker =
    multipleLocationsEnabled && requiresLocationAssignments(effectiveRole);
  const showAccessFields = !hasAccessSwitch || giveAccess;
  const invitesOnSave = hasAccessSwitch && giveAccess;

  const submit = async () => {
    setIsSaving(true);

    try {
      await form.handleSubmit(async (values) => {
        const resolved = {
          ...values,
          locationIds: resolveLocationIds(values.role, values.locationIds),
        };

        if (
          employee?.status === "invited" &&
          hasInviteMetadataChanges(employee, resolved)
        ) {
          setPendingValues(resolved);
          setResendConfirmOpen(true);
          return;
        }

        const completed = await onSave(resolved);
        if (completed) {
          onOpenChange(false);
        }
      })();
    } finally {
      setIsSaving(false);
    }
  };

  const confirmResend = async () => {
    if (!pendingValues) {
      return;
    }

    setIsResending(true);

    try {
      const completed = await onSave(pendingValues);
      if (completed) {
        setResendConfirmOpen(false);
        setPendingValues(null);
        onOpenChange(false);
      }
    } catch {
      // The mutation cache owns the user-facing error.
    } finally {
      setIsResending(false);
    }
  };

  const handleResendConfirmOpenChange = (nextOpen: boolean) => {
    if (isResending) {
      return;
    }

    if (nextOpen && !pendingValues) {
      return;
    }

    setResendConfirmOpen(nextOpen);

    if (!nextOpen) {
      setPendingValues(null);
    }
  };

  const formFooter = (
    <DialogFooter>
      <Button
        type="button"
        isLoading={isSaving}
        disabled={!hasChanges}
        onClick={() => void submit()}
      >
        {invitesOnSave ? (
          <SendIcon data-icon="inline-start" />
        ) : (
          <SaveIcon data-icon="inline-start" />
        )}
        {invitesOnSave ? t("saveAndInvite") : t("save")}
      </Button>
    </DialogFooter>
  );

  return (
    <>
      <ResponsiveAlertDialog
        open={resendConfirmOpen}
        onOpenChange={handleResendConfirmOpenChange}
        title={t("resendDialog.title")}
        description={t("resendDialog.confirm")}
        cancelLabel={t("resendDialog.cancel")}
        cancelDisabled={isResending}
        confirmLabel={t("resendDialog.confirmAction")}
        isLoading={isResending}
        onConfirm={() => void confirmResend()}
      />
      <ResponsiveFormDialog
        open={open}
        onOpenChange={handleDialogOpenChange}
        title={isEditing ? t("editTitle") : t("addTitle")}
        description={isEditing ? t("editDescription") : t("addDescription")}
        closeLabel={t("cancel")}
        footer={formFooter}
      >
        <form id={EMPLOYEE_FORM_ID} className="space-y-6">
          <FieldGroup>
            <div className="grid gap-4 sm:grid-cols-2">
              <Controller
                control={form.control}
                name="firstName"
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel
                      htmlFor="employee-first-name"
                      className={REQUIRED_LABEL_CLASS}
                    >
                      {t("firstNameLabel")}
                    </FieldLabel>
                    <Input
                      {...field}
                      id="employee-first-name"
                      autoComplete="off"
                      disabled={isActive}
                      placeholder={t("firstNamePlaceholder")}
                    />
                    {fieldState.error ? (
                      <FieldError errors={[fieldState.error]} />
                    ) : null}
                  </Field>
                )}
              />

              <Controller
                control={form.control}
                name="lastName"
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel
                      htmlFor="employee-last-name"
                      className={REQUIRED_LABEL_CLASS}
                    >
                      {t("lastNameLabel")}
                    </FieldLabel>
                    <Input
                      {...field}
                      id="employee-last-name"
                      autoComplete="off"
                      disabled={isActive}
                      placeholder={t("lastNamePlaceholder")}
                    />
                    {fieldState.error ? (
                      <FieldError errors={[fieldState.error]} />
                    ) : null}
                  </Field>
                )}
              />
            </div>

            <Controller
              control={form.control}
              name="position"
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor="employee-position">
                    {t("positionLabel")}
                  </FieldLabel>
                  <Input
                    {...field}
                    id="employee-position"
                    autoComplete="off"
                    placeholder={t("positionPlaceholder")}
                  />
                  {fieldState.error ? (
                    <FieldError errors={[fieldState.error]} />
                  ) : null}
                </Field>
              )}
            />

            {showLocationPicker ? (
              <Controller
                control={form.control}
                name="locationIds"
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel
                      htmlFor="employee-locations"
                      className={REQUIRED_LABEL_CLASS}
                    >
                      {t("locationsLabel")}
                    </FieldLabel>
                    <FieldDescription>
                      {t("locationsDescription")}
                    </FieldDescription>
                    <LocationMultiSelect
                      id="employee-locations"
                      locations={locations}
                      value={field.value}
                      onValueChange={field.onChange}
                      invalid={fieldState.invalid}
                      placeholder={t("locationsPlaceholder")}
                      emptyMessage={t("locationsEmpty")}
                      noLocationsMessage={t("noLocationsAvailable")}
                      moreSelectedLabel={(count) =>
                        t("moreSelected", { count })
                      }
                      overflowRemoveLabel={(count) =>
                        t("overflowRemoveLabel", { count })
                      }
                    />
                    {fieldState.error ? (
                      <FieldError errors={[fieldState.error]} />
                    ) : null}
                  </Field>
                )}
              />
            ) : null}

            {hasAccessSwitch ? (
              <Controller
                control={form.control}
                name="giveAccess"
                render={({ field }) => (
                  <Field
                    className="items-center has-[>[data-slot=field-content]]:items-center"
                    orientation="horizontal"
                  >
                    <FieldContent>
                      <FieldLabel htmlFor="employee-give-access">
                        {t("accessLabel")}
                      </FieldLabel>
                      <FieldDescription>
                        {t("accessDescription")}
                      </FieldDescription>
                    </FieldContent>
                    <Switch
                      id="employee-give-access"
                      aria-label={t("accessLabel")}
                      checked={field.value}
                      onCheckedChange={(checked) => {
                        field.onChange(checked);
                        if (!checked) {
                          form.clearErrors(["email", "role"]);
                        }
                      }}
                      size="lg"
                    />
                  </Field>
                )}
              />
            ) : null}

            {showAccessFields ? (
              <>
                <Controller
                  control={form.control}
                  name="email"
                  render={({ field, fieldState }) => (
                    <Field data-invalid={fieldState.invalid}>
                      <FieldLabel
                        htmlFor="employee-email"
                        className={REQUIRED_LABEL_CLASS}
                      >
                        {t("emailLabel")}
                      </FieldLabel>
                      <Input
                        {...field}
                        ref={(node) => {
                          field.ref(node);
                          emailRef.current = node;
                        }}
                        id="employee-email"
                        type="email"
                        inputMode="email"
                        enterKeyHint="next"
                        autoComplete="off"
                        disabled={isActive}
                        placeholder={t("emailPlaceholder")}
                      />
                      {fieldState.error ? (
                        <FieldError errors={[fieldState.error]} />
                      ) : null}
                    </Field>
                  )}
                />

                <Controller
                  control={form.control}
                  name="role"
                  render={({ field, fieldState }) => {
                    const roleSelect = (
                      <Select
                        name={field.name}
                        items={roleItems}
                        value={field.value || null}
                        onValueChange={(value) =>
                          field.onChange(value as EmployeeFormInput["role"])
                        }
                        onOpenChange={(nextOpen) => {
                          if (!nextOpen) {
                            field.onBlur();
                          }
                        }}
                        disabled={isRoleLocked}
                      >
                        <SelectTrigger className="w-full">
                          <SelectValue placeholder={t("rolePlaceholder")} />
                        </SelectTrigger>
                        <SelectContent alignItemWithTrigger={false}>
                          <SelectItem value={ORG_ROLE.EMPLOYEE}>
                            {t("roles.member")}
                          </SelectItem>
                          <SelectItem value={ORG_ROLE.ADMIN}>
                            {t("roles.admin")}
                          </SelectItem>
                        </SelectContent>
                      </Select>
                    );

                    return (
                      <Field data-invalid={fieldState.invalid}>
                        <FieldLabel className={REQUIRED_LABEL_CLASS}>
                          {t("roleLabel")}
                        </FieldLabel>
                        {isRoleLocked ? (
                          <Tooltip>
                            <TooltipTrigger
                              render={
                                <span className="block w-full">
                                  {roleSelect}
                                </span>
                              }
                            />
                            <TooltipContent side="bottom">
                              {t("roleLockedSelf")}
                            </TooltipContent>
                          </Tooltip>
                        ) : (
                          roleSelect
                        )}
                        {fieldState.error ? (
                          <FieldError errors={[fieldState.error]} />
                        ) : null}
                      </Field>
                    );
                  }}
                />
              </>
            ) : null}
          </FieldGroup>
        </form>
      </ResponsiveFormDialog>
    </>
  );
}
