"use client";

import type { CheckResponse, CheckCategory } from "@haccp/shared";
import { CHECK_CATEGORY_VALUES } from "@haccp/shared";
import { ChartGanttIcon, ListIcon, PlusIcon, Trash2Icon } from "lucide-react";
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
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DayPlan } from "@/features/checks/components/day-plan";
import { useIsMobile } from "@/hooks/use-mobile";
import { useRouter } from "@/i18n/navigation";
import { useApiErrorToast } from "@/lib/api/use-api-error-toast";
import { ChecksData } from "./data-table/data";
import { useCheckDelete } from "./hooks/use-check-delete";
import { useChecksQuery } from "./hooks/use-checks-query";
import { filterCheckRows, toCheckRows, type CheckRow } from "./lib/check-rows";
import { checkPath, newCheckPath, whenCardPath } from "./lib/paths";

type View = "list" | "plan";

type ChecksManagerProps = {
  initialChecks: CheckResponse[];
  initialLocationId: string;
};

export function ChecksManager({
  initialChecks,
  initialLocationId,
}: ChecksManagerProps) {
  const t = useTranslations("ChecksPage");
  const tChecks = useTranslations("Checks");
  const router = useRouter();
  const isMobile = useIsMobile();
  const showApiError = useApiErrorToast();
  const checks = useChecksQuery({
    initialData: initialChecks,
    initialLocationId,
  });
  const remove = useCheckDelete();

  const [view, setView] = useState<View>("list");
  const [query, setQuery] = useState("");
  const [deleteTarget, setDeleteTarget] = useState<CheckRow | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const allRows = useMemo(() => toCheckRows(checks.data ?? []), [checks.data]);
  const rows = useMemo(() => filterCheckRows(allRows, query), [allRows, query]);
  const schedules = useMemo(() => rows.flatMap((row) => row.schedules), [rows]);

  const categoryLabels = useMemo(
    () =>
      Object.fromEntries(
        CHECK_CATEGORY_VALUES.map((category) => [
          category,
          tChecks(`categories.${category}`),
        ]),
      ) as Record<CheckCategory, string>,
    [tChecks],
  );

  const appliesToById = useMemo(
    () => new Map(rows.map(({ check }) => [check.id, check.appliesTo])),
    [rows],
  );

  const handleAdd = useCallback(() => router.push(newCheckPath()), [router]);
  const handleEdit = useCallback(
    (row: CheckRow) => router.push(checkPath(row.check.id)),
    [router],
  );
  const handleDuplicate = useCallback(
    (row: CheckRow) => router.push(newCheckPath(row.check.id)),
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
      await remove.mutateAsync(deleteTarget.check.id);
      toast.success(t("toast.deleteSuccess"));
      setDeleteTarget(null);
    } catch (error) {
      showApiError(error);
    } finally {
      setIsDeleting(false);
    }
  }, [deleteTarget, isDeleting, remove, showApiError, t]);

  const scheduleCount = deleteTarget?.schedules.length ?? 0;

  const hasChecks = allRows.length > 0;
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
      {hasChecks ? (
        <div className="hidden w-[250px] @2xl/page:block">{search}</div>
      ) : null}
      <Button
        type="button"
        className="hidden @xl/page:inline-flex"
        onClick={handleAdd}
      >
        <PlusIcon data-icon="inline-start" />
        {t("add")}
      </Button>
      <Button
        type="button"
        size="icon"
        className="@xl/page:hidden"
        aria-label={t("add")}
        onClick={handleAdd}
      >
        <PlusIcon />
      </Button>
    </>
  );

  return (
    <div className="@container/page flex min-h-0 flex-1 flex-col gap-6">
      <MobileHeaderAddAction label={t("add")} onClick={handleAdd} />

      <PageHeader
        title={t("title")}
        className="items-end"
        description={t("description")}
        // Hidden before the header gets crowded enough to wrap it.
        descriptionClassName="hidden @4xl/page:block"
        actions={isMobile ? null : desktopToolbar}
      />

      {hasChecks ? <div className="@2xl/page:hidden">{search}</div> : null}

      {/* The day plan's timeline needs a wide screen, so phones get the list alone. */}
      <div className="max-md:hidden">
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
      </div>

      {checks.isLoading ? (
        <div className="flex items-center justify-center py-24">
          <Spinner className="size-8" />
        </div>
      ) : checks.isError ? (
        <ApiQueryError
          error={checks.error}
          onRetry={() => void checks.refetch()}
        />
      ) : view === "plan" && !isMobile ? (
        <DayPlan
          items={schedules}
          appliesToOf={(schedule) =>
            appliesToById.get(schedule.checkId) ?? null
          }
          onEdit={(schedule) => router.push(whenCardPath(schedule.checkId))}
        />
      ) : (
        <ChecksData
          rows={rows}
          searching={query.trim() !== ""}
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
                name: deleteTarget?.check.name ?? "",
                count: scheduleCount,
              })
            : t("deleteConfirm", { name: deleteTarget?.check.name ?? "" })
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
