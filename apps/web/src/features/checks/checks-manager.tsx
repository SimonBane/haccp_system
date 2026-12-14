"use client";

import type {
  FormCategory,
  FormListItem,
  TaskTemplateResponse,
} from "@haccp/shared";
import { FORM_CATEGORY_VALUES } from "@haccp/shared";
import { ChartGanttIcon, ListIcon, Trash2Icon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useMemo, useState } from "react";
import { toast } from "sonner";
import { ApiQueryError } from "@/components/api-query-error";
import { DataTableAddButton } from "@/components/ui/data-table/data-table-add-button";
import {
  MobileHeaderAddAction,
  PageHeader,
} from "@/components/layout/page-header";
import { ResponsiveAlertDialog } from "@/components/ui/responsive-alert-dialog";
import { Spinner } from "@/components/ui/spinner";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useFormsMutations } from "@/features/forms/hooks/use-forms-mutations";
import { useFormsQuery } from "@/features/forms/hooks/use-forms-query";
import { DayPlan } from "@/features/task-templates/components/day-plan";
import { useTaskTemplatesQuery } from "@/features/task-templates/hooks/use-task-templates-query";
import { useIsMobile } from "@/hooks/use-mobile";
import { useRouter } from "@/i18n/navigation";
import { useApiErrorToast } from "@/lib/api/use-api-error-toast";
import { ChecksData } from "./data-table/data";
import { toCheckRows, type CheckRow } from "./lib/check-rows";
import { checkPath, newCheckPath, whenCardPath } from "./lib/paths";

type View = "list" | "plan";

type ChecksManagerProps = {
  initialForms: FormListItem[];
  initialSchedules: TaskTemplateResponse[];
  initialLocationId: string;
};

export function ChecksManager({
  initialForms,
  initialSchedules,
  initialLocationId,
}: ChecksManagerProps) {
  const t = useTranslations("ChecksPage");
  const tForms = useTranslations("Forms");
  const router = useRouter();
  const isMobile = useIsMobile();
  const showApiError = useApiErrorToast();
  const forms = useFormsQuery({ initialData: initialForms });
  const schedules = useTaskTemplatesQuery({
    initialData: initialSchedules,
    initialLocationId,
  });
  const { remove } = useFormsMutations();

  const [view, setView] = useState<View>("list");
  const [deleteTarget, setDeleteTarget] = useState<CheckRow | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const rows = useMemo(
    () => toCheckRows(forms.data ?? [], schedules.data ?? []),
    [forms.data, schedules.data],
  );

  const categoryLabels = useMemo(
    () =>
      Object.fromEntries(
        FORM_CATEGORY_VALUES.map((category) => [
          category,
          tForms(`categories.${category}`),
        ]),
      ) as Record<FormCategory, string>,
    [tForms],
  );

  const appliesToById = useMemo(
    () => new Map((forms.data ?? []).map((form) => [form.id, form.appliesTo])),
    [forms.data],
  );

  const handleAdd = useCallback(() => router.push(newCheckPath()), [router]);
  const handleEdit = useCallback(
    (row: CheckRow) => router.push(checkPath(row.form.id)),
    [router],
  );
  const handleDuplicate = useCallback(
    (row: CheckRow) => router.push(newCheckPath(row.form.id)),
    [router],
  );
  const handleDelete = useCallback((row: CheckRow) => {
    setIsDeleting(false);
    setDeleteTarget(row);
  }, []);

  const confirmDelete = useCallback(async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    try {
      await remove.mutateAsync(deleteTarget.form.id);
      toast.success(t("toast.deleteSuccess"));
      setDeleteTarget(null);
    } catch (error) {
      showApiError(error);
    } finally {
      setIsDeleting(false);
    }
  }, [deleteTarget, isDeleting, remove, showApiError, t]);

  const isLoading = forms.isLoading || schedules.isLoading;
  const failed = forms.isError ? forms : schedules.isError ? schedules : null;
  const scheduleCount = deleteTarget?.form.templateCount ?? 0;

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-6">
      <MobileHeaderAddAction label={t("add")} onClick={handleAdd} />

      <PageHeader title={t("title")} description={t("description")} />

      {/* The day plan's timeline needs a wide screen, so phones get the list alone. */}
      <div className="flex items-center justify-between gap-4 max-md:hidden">
        <Tabs value={view} onValueChange={(next) => setView(next as View)}>
          <TabsList variant="line" aria-label={t("views.label")}>
            <TabsTrigger value="list">
              <ListIcon aria-hidden />
              {t("views.list")}
            </TabsTrigger>
            <TabsTrigger value="plan">
              <ChartGanttIcon aria-hidden />
              {t("views.plan")}
            </TabsTrigger>
          </TabsList>
        </Tabs>
        <DataTableAddButton onClick={handleAdd} label={t("add")} />
      </div>

      {isLoading ? (
        <div className="flex items-center justify-center py-24">
          <Spinner className="size-8" />
        </div>
      ) : failed ? (
        <ApiQueryError
          error={failed.error}
          onRetry={() => void failed.refetch()}
        />
      ) : view === "plan" && !isMobile ? (
        <DayPlan
          items={schedules.data ?? []}
          appliesToOf={(schedule) => appliesToById.get(schedule.formId) ?? null}
          onEdit={(schedule) => router.push(whenCardPath(schedule.formId))}
        />
      ) : (
        <ChecksData
          rows={rows}
          categoryLabels={categoryLabels}
          onAdd={handleAdd}
          onEdit={handleEdit}
          onDuplicate={handleDuplicate}
          onDelete={handleDelete}
        />
      )}

      <ResponsiveAlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open && !isDeleting) setDeleteTarget(null);
        }}
        title={t("deleteDialog.title")}
        description={
          scheduleCount > 0
            ? t("deleteConfirmScheduled", {
                name: deleteTarget?.form.name ?? "",
                count: scheduleCount,
              })
            : t("deleteConfirm", { name: deleteTarget?.form.name ?? "" })
        }
        cancelLabel={t("deleteDialog.cancel")}
        confirmLabel={t("deleteDialog.confirm")}
        confirmIcon={<Trash2Icon data-icon="inline-start" />}
        isLoading={isDeleting}
        cancelDisabled={isDeleting}
        onConfirm={confirmDelete}
      />
    </div>
  );
}
