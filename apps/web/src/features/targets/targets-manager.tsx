"use client";

import {
  TARGET_KIND,
  type TargetInput,
  type TargetResponse,
} from "@haccp/shared";
import {
  ChevronsDownUpIcon,
  ChevronsUpDownIcon,
  PlusIcon,
  SearchXIcon,
  Trash2Icon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useCallback, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { ApiQueryError } from "@/components/api-query-error";
import {
  MobileHeaderAddAction,
  PageHeader,
} from "@/components/layout/page-header";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { ResponsiveAlertDialog } from "@/components/ui/responsive-alert-dialog";
import { SearchInput } from "@/components/ui/search-input";
import { Spinner } from "@/components/ui/spinner";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { SelectionActions } from "@/features/targets/components/selection-actions";
import type { TargetActions } from "@/features/targets/components/target-actions-menu";
import { TargetFilters } from "@/features/targets/components/target-filters";
import { TargetList } from "@/features/targets/components/target-list";
import { TargetsOnboarding } from "@/features/targets/components/targets-onboarding";
import { useTargetsMutations } from "@/features/targets/hooks/use-targets-mutations";
import { useTargetsQuery } from "@/features/targets/hooks/use-targets-query";
import { planContentsCopy } from "@/features/targets/lib/duplicate-contents";
import {
  planPartChanges,
  type PartDraft,
} from "@/features/targets/lib/room-parts";
import {
  anyAreaOpen,
  buildTargetRows,
  expandableAreaIds,
  moveDestinations,
  planDeletion,
  summarizeAreas,
  visibleSelection,
  type TargetFilter,
  withParts,
} from "@/features/targets/lib/target-tree";
import {
  TargetsForm,
  type TargetsFormDefaults,
} from "@/features/targets/targets-form";
import { useElementWidth } from "@/hooks/use-element-width";
import { useIsMobile } from "@/hooks/use-mobile";
import { useRowSelection } from "@/hooks/use-row-selection";
import { useApiErrorToast } from "@/lib/api/use-api-error-toast";
import { cn } from "@/lib/utils";

type TargetsManagerProps = {
  initialItems: TargetResponse[];
  initialLocationId: string;
};

export function TargetsManager({
  initialItems,
  initialLocationId,
}: TargetsManagerProps) {
  const t = useTranslations("TargetsPage");
  const showApiError = useApiErrorToast();
  const isMobile = useIsMobile();
  const pageRef = useRef<HTMLDivElement>(null);
  const pageWidth = useElementWidth(pageRef);
  // The width where Add shrinks to its icon (`@xl/page`): rows drop their checkboxes there too.
  const compact = pageWidth !== null && pageWidth < 576;
  const {
    data: items = [],
    isLoading,
    isError,
    error,
    refetch,
  } = useTargetsQuery({ initialData: initialItems, initialLocationId });
  const { create, duplicate, update, remove } = useTargetsMutations();

  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<TargetFilter>("all");
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const {
    selected,
    toggle: toggleRow,
    replace: replaceSelection,
    clear: clearSelection,
  } = useRowSelection();
  const [isBulkPending, setIsBulkPending] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [formDefaults, setFormDefaults] = useState<TargetsFormDefaults>({
    kind: TARGET_KIND.EQUIPMENT,
    parentId: null,
    inArea: false,
  });
  const [editingTarget, setEditingTarget] = useState<TargetResponse | null>(
    null,
  );
  // Captured on open, like the target, so a background refetch never resets the sheet.
  const [editingParts, setEditingParts] = useState<TargetResponse[]>([]);
  const [duplicateSource, setDuplicateSource] = useState<TargetResponse | null>(
    null,
  );
  const [deleteTarget, setDeleteTarget] = useState<TargetResponse | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);

  const summaries = useMemo(() => summarizeAreas(items), [items]);
  const isOpen = useCallback((areaId: string) => opened.has(areaId), [opened]);
  const rows = useMemo(
    () => buildTargetRows(items, { query, isOpen, filter }),
    [items, query, isOpen, filter],
  );
  const expandable = useMemo(
    () => expandableAreaIds(items, filter),
    [items, filter],
  );
  const someAreaOpen = anyAreaOpen(rows, expandable, isOpen);
  const showExpandToggle = !isMobile && expandable.size > 0;
  const toggleAllAreas = () =>
    setOpened(someAreaOpen ? new Set() : new Set(expandable));

  const selectedIds = useMemo(
    () => visibleSelection(selected, rows),
    [selected, rows],
  );
  const selectedItems = items.filter((item) => selectedIds.has(item.id));
  const destinations = useMemo(
    () => moveDestinations(items, selectedIds),
    [items, selectedIds],
  );
  const deletion = useMemo(
    () => planDeletion(items, withParts(items, selectedIds)),
    [items, selectedIds],
  );
  // Parts go with their room unseen, so only the rows the admin picked are counted.
  const deletableCount = deletion.waves
    .flat()
    .filter((item) => item.kind !== TARGET_KIND.COMPONENT).length;
  // Without checkboxes a row tap toggles it, as on a phone.
  const tapSelecting = (isMobile || compact) && selectedIds.size > 0;

  const setAreaOpen = useCallback((areaId: string, open: boolean) => {
    setOpened((current) => {
      const next = new Set(current);
      if (open) next.add(areaId);
      else next.delete(areaId);
      return next;
    });
  }, []);

  const visibleIds = useMemo(() => rows.map((row) => row.target.id), [rows]);
  const allSelected = visibleIds.every((id) => selectedIds.has(id));
  const toggleSelected = useCallback(
    (id: string, extend: boolean) => toggleRow(id, visibleIds, extend),
    [toggleRow, visibleIds],
  );

  const openCreateForm = useCallback((defaults: TargetsFormDefaults) => {
    setEditingTarget(null);
    setEditingParts([]);
    setDuplicateSource(null);
    setFormDefaults(defaults);
    setFormOpen(true);
  }, []);

  const openAdd = () =>
    openCreateForm({
      kind: TARGET_KIND.EQUIPMENT,
      parentId: null,
      inArea: false,
    });

  const actions = useMemo<TargetActions>(
    () => ({
      onEdit: (target) => {
        setEditingTarget(target);
        setEditingParts(summaries.get(target.id)?.parts ?? []);
        setDuplicateSource(null);
        setFormOpen(true);
      },
      onDuplicate: (target) => {
        setEditingTarget(null);
        setEditingParts([]);
        setDuplicateSource(target);
        setFormOpen(true);
      },
      onDelete: (target) => {
        // Parts go along with a room; what stands in it has to be moved or deleted first.
        if ((summaries.get(target.id)?.inside ?? 0) > 0) {
          toast.error(t("deleteDialog.areaNotEmpty", { name: target.name }));
          return;
        }
        setIsDeleting(false);
        setDeleteTarget(target);
      },
    }),
    [summaries, t],
  );

  const addToArea = useCallback(
    (area: TargetResponse) => {
      setAreaOpen(area.id, true);
      openCreateForm({
        kind: TARGET_KIND.EQUIPMENT,
        parentId: area.id,
        inArea: true,
      });
    },
    [openCreateForm, setAreaOpen],
  );

  const reparentSelected = async (parentId: string | null) => {
    const changes = selectedItems.filter(
      (item) => item.parentId !== parentId && item.id !== parentId,
    );
    setIsBulkPending(true);
    const results = await Promise.allSettled(
      changes.map((item) =>
        update.mutateAsync({
          id: item.id,
          input: {
            name: item.name,
            kind: item.kind,
            parentId,
            limits: item.limits,
          },
        }),
      ),
    );
    setIsBulkPending(false);

    const done = results.filter((result) => result.status === "fulfilled");
    const failure = results.find((result) => result.status === "rejected");
    if (done.length > 0) {
      toast.success(
        parentId
          ? t("selection.moved", { count: done.length })
          : t("selection.madeStandalone", { count: done.length }),
      );
    }
    if (failure) showApiError(failure.reason);
    clearSelection();
    if (parentId) setAreaOpen(parentId, true);
  };

  /** Deepest first, since the API refuses to delete an area that still holds items; a failed wave stops the rest. */
  const runDeletion = useCallback(
    async (waves: TargetResponse[][]) => {
      const deleted: TargetResponse[] = [];
      for (const wave of waves) {
        const results = await Promise.allSettled(
          wave.map((item) => remove.mutateAsync(item.id)),
        );
        const failure = results.find((result) => result.status === "rejected");
        deleted.push(
          ...wave.filter((_, index) => results[index].status === "fulfilled"),
        );
        if (failure) return { deleted, failure: failure.reason as unknown };
      }
      return { deleted, failure: null };
    },
    [remove],
  );

  const deleteSelected = async () => {
    if (isBulkPending) return;
    setIsBulkPending(true);
    const { deleted, failure } = await runDeletion(deletion.waves);
    await refetch();
    setIsBulkPending(false);
    setBulkDeleteOpen(false);

    const done = deleted.filter(
      (item) => item.kind !== TARGET_KIND.COMPONENT,
    ).length;
    if (done > 0) toast.success(t("selection.deleted", { count: done }));
    if (failure) showApiError(failure);
    clearSelection();
  };

  const confirmDelete = useCallback(async () => {
    if (!deleteTarget || isDeleting) return;
    setIsDeleting(true);
    const { waves } = planDeletion(
      items,
      withParts(items, new Set([deleteTarget.id])),
    );
    const { failure } = await runDeletion(waves);
    await refetch();
    if (failure) {
      setIsDeleting(false);
      showApiError(failure);
      return;
    }
    toast.success(t("toast.deleteSuccess"));
    setDeleteTarget(null);
  }, [deleteTarget, isDeleting, items, refetch, runDeletion, showApiError, t]);

  // Only clear `open` — clearing the record mid-exit would swap the dialog's content.
  const handleFormOpenChange = useCallback((open: boolean) => {
    if (!open) setFormOpen(false);
  }, []);

  // The room is saved first; a part that then fails is reported, and the list shows what did save.
  const saveParts = useCallback(
    async (roomId: string, parts: PartDraft[]) => {
      const { add, remove: removed } = planPartChanges(
        summaries.get(roomId)?.parts ?? [],
        parts,
      );
      const results = await Promise.allSettled([
        ...add.map((name) =>
          create.mutateAsync({
            name,
            kind: TARGET_KIND.COMPONENT,
            parentId: roomId,
            limits: {},
          }),
        ),
        ...removed.map((part) => remove.mutateAsync(part.id)),
      ]);
      const failure = results.find((result) => result.status === "rejected");
      if (failure) showApiError(failure.reason);
    },
    [create, remove, showApiError, summaries],
  );

  const handleSubmit = useCallback(
    async (
      values: TargetInput,
      copyContents: boolean,
      parts: PartDraft[] | null,
    ) => {
      if (editingTarget) {
        await update.mutateAsync({ id: editingTarget.id, input: values });
        if (parts) await saveParts(editingTarget.id, parts);
        toast.success(t("toast.updateSuccess"));
        return;
      }

      if (!duplicateSource && parts) {
        const room = await create.mutateAsync(values);
        await saveParts(room.id, parts);
        toast.success(t("toast.createSuccess", { name: values.name }));
        return;
      }

      if (duplicateSource && copyContents) {
        const contents = planContentsCopy(
          items,
          duplicateSource.id,
          values,
          (name, attempt) =>
            attempt === 1
              ? t("duplicateSuggestedName", { name })
              : t("duplicateSuggestedNameNumbered", { name, number: attempt }),
        );
        await duplicate.mutateAsync({
          sourceId: duplicateSource.id,
          input: { target: values, contents },
        });
      } else {
        await create.mutateAsync(values);
      }
      toast.success(
        duplicateSource
          ? t("toast.duplicateSuccess")
          : t("toast.createSuccess", { name: values.name }),
      );
    },
    [
      create,
      duplicate,
      duplicateSource,
      editingTarget,
      items,
      saveParts,
      t,
      update,
    ],
  );

  const selectionActionsProps = {
    count: selectedIds.size,
    destinations,
    canMakeStandalone: selectedItems.some((item) => item.parentId !== null),
    canDelete: deletableCount > 0,
    isPending: isBulkPending,
    onMove: (areaId: string) => void reparentSelected(areaId),
    onMakeStandalone: () => void reparentSelected(null),
    allSelected,
    onDelete: () => setBulkDeleteOpen(true),
    onSelectAll: () => replaceSelection(visibleIds),
    onClear: clearSelection,
  };

  const hasList = !isLoading && !isError && items.length > 0;
  const search = (
    <SearchInput
      value={query}
      onSearch={setQuery}
      placeholder={t("searchPlaceholder")}
      aria-label={t("searchPlaceholder")}
      className="h-(--control-h) w-full bg-card"
    />
  );
  const expandLabel = t(someAreaOpen ? "collapseAll" : "expandAll");
  const expandToggle = showExpandToggle ? (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            // The filter chips' height, so the row keeps its height when the toggle comes and goes.
            size="icon-sm"
            // Search opens every match, so the toggle steps aside but keeps its place.
            className={cn("text-muted-foreground", query.trim() && "invisible")}
            aria-label={expandLabel}
            onClick={toggleAllAreas}
          />
        }
      >
        {someAreaOpen ? <ChevronsDownUpIcon /> : <ChevronsUpDownIcon />}
      </TooltipTrigger>
      <TooltipContent>{expandLabel}</TooltipContent>
    </Tooltip>
  ) : null;
  const desktopToolbar = hasList ? (
    <>
      {/* A narrow page drops the search to its own row first, then shrinks Add to its icon. */}
      <div className="hidden w-[250px] @2xl/page:block">{search}</div>
      <Button
        type="button"
        className="hidden @xl/page:inline-flex"
        onClick={openAdd}
      >
        <PlusIcon data-icon="inline-start" />
        {t("add")}
      </Button>
      <Button
        type="button"
        size="icon"
        className="@xl/page:hidden"
        aria-label={t("add")}
        onClick={openAdd}
      >
        <PlusIcon />
      </Button>
    </>
  ) : null;

  return (
    <div
      ref={pageRef}
      className="@container/page flex min-h-0 flex-1 flex-col gap-6"
    >
      <MobileHeaderAddAction label={t("add")} onClick={openAdd} />

      <PageHeader
        title={t("title")}
        className="items-end"
        description={t("description")}
        // Hidden before the header gets crowded enough to wrap it.
        descriptionClassName="hidden @4xl/page:block"
        actions={isMobile ? null : desktopToolbar}
      />

      {isLoading ? (
        <div className="flex items-center justify-center py-24">
          <Spinner className="size-8" />
        </div>
      ) : isError ? (
        <ApiQueryError error={error} onRetry={() => void refetch()} />
      ) : items.length === 0 ? (
        <TargetsOnboarding
          onAddArea={() =>
            openCreateForm({
              kind: TARGET_KIND.AREA,
              parentId: null,
              inArea: false,
            })
          }
          onAddLooseEquipment={() =>
            openCreateForm({
              kind: TARGET_KIND.EQUIPMENT,
              parentId: null,
              inArea: false,
            })
          }
        />
      ) : (
        <section
          aria-label={t("title")}
          className="flex min-w-0 flex-1 flex-col gap-3"
        >
          <div className="@2xl/page:hidden">{search}</div>
          <div className="flex items-center justify-between gap-2">
            <TargetFilters
              value={filter}
              onChange={(next) => {
                setFilter(next);
                clearSelection();
              }}
            />
            {expandToggle}
          </div>

          {rows.length === 0 ? (
            <Empty className="flex-none">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <SearchXIcon />
                </EmptyMedia>
                <EmptyTitle>
                  {query.trim()
                    ? t("noResults")
                    : filter === "area"
                      ? t("emptyAreas")
                      : t("emptyEquipment")}
                </EmptyTitle>
              </EmptyHeader>
            </Empty>
          ) : (
            <TargetList
              rows={rows}
              summaries={summaries}
              hasFoldSlot={expandable.size > 0}
              isMobile={isMobile}
              compact={compact}
              tapSelecting={tapSelecting}
              showCheckboxes={!compact && (!isMobile || tapSelecting)}
              selected={selectedIds}
              onToggleSelected={toggleSelected}
              onStartSelecting={(id) => replaceSelection([id])}
              isOpen={isOpen}
              onOpenChange={setAreaOpen}
              onAddToArea={addToArea}
              actions={actions}
            />
          )}

          {selectedIds.size > 0 ? (
            <SelectionActions {...selectionActionsProps} />
          ) : null}
        </section>
      )}

      <ResponsiveAlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open && !isDeleting) setDeleteTarget(null);
        }}
        title={t(
          deleteTarget?.kind === TARGET_KIND.AREA
            ? "deleteDialog.areaTitle"
            : "deleteDialog.equipmentTitle",
        )}
        description={
          deleteTarget
            ? t(
                (summaries.get(deleteTarget.id)?.parts.length ?? 0) > 0
                  ? "deleteAreaConfirm"
                  : "deleteConfirm",
                { name: deleteTarget.name },
              )
            : t("deleteDialog.fallback")
        }
        cancelLabel={t("deleteDialog.cancel")}
        confirmLabel={t("deleteDialog.confirm")}
        confirmIcon={<Trash2Icon data-icon="inline-start" />}
        isLoading={isDeleting}
        cancelDisabled={isDeleting}
        onConfirm={confirmDelete}
      />

      <ResponsiveAlertDialog
        open={bulkDeleteOpen}
        onOpenChange={(open) => {
          if (!open && !isBulkPending) setBulkDeleteOpen(false);
        }}
        title={t("selection.deleteTitle", { count: deletableCount })}
        description={
          deletion.kept.length > 0
            ? `${t("selection.deleteDescription")} ${t("selection.deleteKept", {
                count: deletion.kept.length,
                names: deletion.kept.map((item) => item.name).join(", "),
              })}`
            : t("selection.deleteDescription")
        }
        cancelLabel={t("deleteDialog.cancel")}
        confirmLabel={t("deleteDialog.confirm")}
        confirmIcon={<Trash2Icon data-icon="inline-start" />}
        isLoading={isBulkPending}
        cancelDisabled={isBulkPending}
        onConfirm={() => void deleteSelected()}
      />

      <TargetsForm
        open={formOpen}
        onOpenChange={handleFormOpenChange}
        target={editingTarget}
        duplicateSource={duplicateSource}
        suggestedDuplicateName={
          duplicateSource
            ? t("duplicateSuggestedName", { name: duplicateSource.name })
            : undefined
        }
        defaults={formDefaults}
        items={items}
        parts={editingParts}
        onSubmit={handleSubmit}
      />
    </div>
  );
}
