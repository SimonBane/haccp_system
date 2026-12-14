"use client";

import { TARGET_KIND, type TargetResponse } from "@haccp/shared";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  PlusIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useId } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  TargetActionsMenu,
  type TargetActions,
} from "@/features/targets/components/target-actions-menu";
import { ItemRange } from "@/features/targets/components/item-range";
import { storedRanges } from "@/features/targets/lib/item-limits";
import { TARGET_KIND_ICONS } from "@/features/targets/lib/target-kinds";
import type { TargetListRow } from "@/features/targets/lib/target-tree";
import { useLongPress } from "@/hooks/use-long-press";
import { cn } from "@/lib/utils";

// Desktop: a child's expand slot sits under its parent's icon; phones fold on the trailing edge.
const DEPTH_REM = { desktop: 2, mobile: 1.25 };

type TargetListProps = {
  rows: TargetListRow[];
  childCounts: ReadonlyMap<string, number>;
  isMobile: boolean;
  showCheckboxes: boolean;
  selected: ReadonlySet<string>;
  onToggleSelected: (id: string) => void;
  onToggleAll: () => void;
  onStartSelecting: (id: string) => void;
  isOpen: (areaId: string) => boolean;
  onOpenChange: (areaId: string, open: boolean) => void;
  onAddToArea: (area: TargetResponse) => void;
  actions: TargetActions;
};

export function TargetList({
  rows,
  childCounts,
  isMobile,
  showCheckboxes,
  selected,
  onToggleSelected,
  onToggleAll,
  onStartSelecting,
  isOpen,
  onOpenChange,
  onAddToArea,
  actions,
}: TargetListProps) {
  const t = useTranslations("TargetsPage");
  const allSelected =
    rows.length > 0 && rows.every((row) => selected.has(row.target.id));

  return (
    <div className="overflow-hidden rounded-xl bg-card shadow-xs ring-1 ring-foreground/10">
      {isMobile ? null : (
        <div className="flex h-10 items-center gap-2 bg-muted/60 px-2 text-xs font-medium">
          <span className="flex w-8 justify-center">
            <Checkbox
              checked={allSelected}
              onCheckedChange={onToggleAll}
              aria-label={t("selection.selectAll")}
            />
          </span>
          <span className="min-w-0 flex-1">{t("columns.name")}</span>
          <span className="hidden w-32 shrink-0 lg:block">
            {t("columns.type")}
          </span>
          <span aria-hidden className="w-20 shrink-0" />
        </div>
      )}
      <ul aria-label={t("title")} className="divide-y border-t md:border-t-0">
        {rows.map((row) => (
          <TargetListItem
            key={row.target.id}
            target={row.target}
            depth={row.depth}
            childCount={childCounts.get(row.target.id) ?? 0}
            isMobile={isMobile}
            showCheckbox={showCheckboxes}
            selected={selected.has(row.target.id)}
            onToggleSelected={onToggleSelected}
            onStartSelecting={onStartSelecting}
            open={isOpen(row.target.id)}
            onOpenChange={onOpenChange}
            onAddToArea={onAddToArea}
            actions={actions}
          />
        ))}
      </ul>
    </div>
  );
}

type TargetListItemProps = {
  target: TargetResponse;
  depth: number;
  childCount: number;
  isMobile: boolean;
  showCheckbox: boolean;
  selected: boolean;
  onToggleSelected: (id: string) => void;
  onStartSelecting: (id: string) => void;
  open: boolean;
  onOpenChange: (areaId: string, open: boolean) => void;
  onAddToArea: (area: TargetResponse) => void;
  actions: TargetActions;
};

function TargetListItem({
  target,
  depth,
  childCount,
  isMobile,
  showCheckbox,
  selected,
  onToggleSelected,
  onStartSelecting,
  open,
  onOpenChange,
  onAddToArea,
  actions,
}: TargetListItemProps) {
  const t = useTranslations("TargetsPage");
  const checkboxId = useId();
  const isArea = target.kind === TARGET_KIND.AREA;
  const canFold = isArea && childCount > 0;
  const KindIcon = TARGET_KIND_ICONS[target.kind];
  const selecting = isMobile && showCheckbox;
  const { ref } = useLongPress(
    () => onStartSelecting(target.id),
    isMobile && !showCheckbox,
  );

  const hasRange =
    target.kind !== TARGET_KIND.COMPONENT &&
    storedRanges(target.limits).length > 0;
  const meta =
    isArea || hasRange ? (
      <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
        {isArea ? <span>{t("itemsInside", { count: childCount })}</span> : null}
        <ItemRange target={target} />
      </span>
    ) : null;

  const nameBlock = (
    <>
      <span
        className={cn(
          "flex shrink-0 items-center justify-center rounded-lg",
          isMobile ? "size-9" : "size-8",
          isArea ? "bg-muted" : "border text-muted-foreground",
        )}
      >
        <KindIcon className="size-4" />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span
          className={cn(
            "line-clamp-2 wrap-break-word",
            (isArea || depth === 0) && "font-medium",
          )}
        >
          {target.name}
        </span>
        {meta}
      </span>
    </>
  );

  const foldButton = canFold ? (
    <Button
      type="button"
      variant="ghost"
      size={isMobile ? "icon" : "icon-xs"}
      className={cn(
        "text-foreground aria-expanded:bg-transparent aria-expanded:text-foreground aria-expanded:hover:bg-muted",
        isMobile && "size-11",
      )}
      aria-expanded={open}
      aria-label={t(open ? "collapseArea" : "expandArea", {
        name: target.name,
      })}
      onClick={() => onOpenChange(target.id, !open)}
    >
      {isMobile ? (
        open ? (
          <ChevronUpIcon />
        ) : (
          <ChevronDownIcon />
        )
      ) : open ? (
        <ChevronDownIcon />
      ) : (
        <ChevronRightIcon />
      )}
    </Button>
  ) : null;

  return (
    <li
      ref={ref}
      className={cn(
        "flex items-center gap-2 px-2 text-sm",
        isMobile ? "min-h-15" : "min-h-13",
        depth > 0 && "bg-muted/30",
        !selecting && "cursor-pointer hover:bg-muted/50",
        selected && "bg-primary/5",
      )}
      // Pointer-only: the name button stays the keyboard path to edit.
      onClick={(event) => {
        if (selecting) return;
        const clicked = event.target as HTMLElement;
        if (
          clicked.closest("button, [data-row-ignore]") ||
          clicked.closest('[role="menu"]')
        ) {
          return;
        }
        actions.onEdit(target);
      }}
    >
      {showCheckbox ? (
        <span
          data-row-ignore
          className="flex w-8 shrink-0 items-center justify-center self-stretch"
        >
          <Checkbox
            id={checkboxId}
            checked={selected}
            onCheckedChange={() => onToggleSelected(target.id)}
            aria-label={t("selection.select", { name: target.name })}
          />
        </span>
      ) : null}
      {isMobile && depth === 0 ? null : (
        <span
          aria-hidden
          className="shrink-0"
          style={{
            width: `${depth * (isMobile ? DEPTH_REM.mobile : DEPTH_REM.desktop)}rem`,
          }}
        />
      )}
      {isMobile
        ? null
        : (foldButton ?? <span aria-hidden className="size-6 shrink-0" />)}
      {selecting ? (
        <label
          htmlFor={checkboxId}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 py-2"
        >
          {nameBlock}
        </label>
      ) : (
        <button
          type="button"
          onClick={() => actions.onEdit(target)}
          className="-my-px flex min-w-0 flex-1 cursor-pointer items-center gap-3 self-stretch rounded-md py-2 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          {nameBlock}
        </button>
      )}
      {isMobile ? null : (
        <span className="hidden w-32 shrink-0 text-muted-foreground lg:block">
          {t(`kinds.${target.kind}`)}
        </span>
      )}
      {selecting ? null : isMobile ? (
        <span
          data-row-ignore
          className="flex shrink-0 items-center self-stretch"
        >
          {foldButton}
          <TargetActionsMenu
            target={target}
            actions={actions}
            onAddInside={isArea ? () => onAddToArea(target) : undefined}
            onSelect={() => onStartSelecting(target.id)}
          />
        </span>
      ) : (
        <span
          data-row-ignore
          className="flex w-20 shrink-0 items-center justify-end gap-1 self-stretch"
        >
          {isArea ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              className="text-muted-foreground"
              aria-label={t("addTo", { name: target.name })}
              onClick={() => onAddToArea(target)}
            >
              <PlusIcon />
            </Button>
          ) : null}
          <TargetActionsMenu target={target} actions={actions} />
        </span>
      )}
    </li>
  );
}
