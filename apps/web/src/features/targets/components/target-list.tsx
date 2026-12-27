"use client";

import { TARGET_KIND, type TargetResponse } from "@haccp/shared";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  PlusIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useRef } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  TargetActionsMenu,
  type TargetActions,
} from "@/features/targets/components/target-actions-menu";
import { ItemRange } from "@/features/targets/components/item-range";
import { storedRanges } from "@/features/targets/lib/item-limits";
import { TARGET_KIND_ICONS } from "@/features/targets/lib/target-kinds";
import type {
  AreaSummary,
  TargetListRow,
} from "@/features/targets/lib/target-tree";
import { useLongPress } from "@/hooks/use-long-press";
import { cn } from "@/lib/utils";

// Desktop: a child's expand slot sits under its parent's icon; phones fold on the trailing edge.
const DEPTH_REM = { desktop: 2, mobile: 1.25 };

// Only where a pointer can hover; a touch screen keeps its checkboxes in view.
const REVEAL_ON_HOVER =
  "[@media(hover:hover)]:opacity-0 focus-within:opacity-100";

type TargetListProps = {
  rows: TargetListRow[];
  summaries: ReadonlyMap<string, AreaSummary>;
  /** False in a flat view, so names line up with the title instead of an empty chevron slot. */
  hasFoldSlot: boolean;
  isMobile: boolean;
  /** The page is too narrow for the checkbox gutter: rows fill it and selection is by tap. */
  compact: boolean;
  /** Selection is active without a checkbox to click, so a row tap toggles the row. */
  tapSelecting: boolean;
  showCheckboxes: boolean;
  selected: ReadonlySet<string>;
  /** `extend`: shift was held, so the range from the last clicked row follows. */
  onToggleSelected: (id: string, extend: boolean) => void;
  onStartSelecting: (id: string) => void;
  isOpen: (areaId: string) => boolean;
  onOpenChange: (areaId: string, open: boolean) => void;
  onAddToArea: (area: TargetResponse) => void;
  actions: TargetActions;
};

export function TargetList({
  rows,
  summaries,
  hasFoldSlot,
  isMobile,
  compact,
  tapSelecting,
  showCheckboxes,
  selected,
  onToggleSelected,
  onStartSelecting,
  isOpen,
  onOpenChange,
  onAddToArea,
  actions,
}: TargetListProps) {
  const t = useTranslations("TargetsPage");
  const revealCheckboxes = selected.size === 0 && REVEAL_ON_HOVER;

  return (
    // Desktop insets the rows so the checkbox in the side padding keeps clear of both edges.
    <ul aria-label={t("title")} className={cn(!isMobile && !compact && "ps-2")}>
      {rows.map((row, index) => (
        <TargetListItem
          key={row.target.id}
          row={row}
          joinsAbove={selected.has(rows[index - 1]?.target.id ?? "")}
          joinsBelow={selected.has(rows[index + 1]?.target.id ?? "")}
          summary={summaries.get(row.target.id)}
          hasFoldSlot={hasFoldSlot}
          isMobile={isMobile}
          compact={compact}
          tapSelecting={tapSelecting}
          showCheckbox={showCheckboxes}
          revealCheckbox={revealCheckboxes}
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
  );
}

type TargetListItemProps = {
  row: TargetListRow;
  /** The neighbouring row is selected too, so the two read as one block. */
  joinsAbove: boolean;
  joinsBelow: boolean;
  summary: AreaSummary | undefined;
  hasFoldSlot: boolean;
  isMobile: boolean;
  compact: boolean;
  tapSelecting: boolean;
  showCheckbox: boolean;
  revealCheckbox: string | false;
  selected: boolean;
  onToggleSelected: (id: string, extend: boolean) => void;
  onStartSelecting: (id: string) => void;
  open: boolean;
  onOpenChange: (areaId: string, open: boolean) => void;
  onAddToArea: (area: TargetResponse) => void;
  actions: TargetActions;
};

function TargetListItem({
  row: { target, depth, roomName },
  joinsAbove,
  joinsBelow,
  summary,
  hasFoldSlot,
  isMobile,
  compact,
  tapSelecting,
  showCheckbox,
  revealCheckbox,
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
  const shiftHeld = useRef(false);
  const isArea = target.kind === TARGET_KIND.AREA;
  const inside = summary?.inside ?? 0;
  const canFold = hasFoldSlot && isArea && inside > 0;
  const KindIcon = TARGET_KIND_ICONS[target.kind];
  const selecting = tapSelecting;
  const { ref } = useLongPress(
    () => onStartSelecting(target.id),
    isMobile && !tapSelecting,
  );

  const hasRange = storedRanges(target.limits).length > 0;
  const contents = [
    roomName,
    ...(summary?.parts.map((part) => part.name) ?? []),
  ].filter(Boolean);
  const meta = (
    <>
      {contents.length > 0 ? (
        <span className="truncate text-xs text-muted-foreground">
          {contents.join(" · ")}
        </span>
      ) : null}
      {/* Below `lg` the range column is hidden, so the range joins the name. */}
      {hasRange ? (
        <span
          className={cn(
            "flex min-w-0 text-xs text-muted-foreground",
            !isMobile && "lg:hidden",
          )}
        >
          <ItemRange target={target} />
        </span>
      ) : null}
    </>
  );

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

  const checkbox = showCheckbox ? (
    <span
      data-row-ignore
      className={cn(
        "flex shrink-0 items-center justify-center",
        // Desktop hangs it in the page's side padding, so revealing it never moves the row.
        isMobile
          ? "w-8 self-stretch"
          : "absolute inset-y-0 -left-6 w-4 transition-opacity group-hover/row:opacity-100",
        !isMobile && revealCheckbox,
      )}
      onClickCapture={(event) => {
        shiftHeld.current = event.shiftKey;
      }}
      // A shift-click would otherwise also select the text between the two rows.
      onMouseDown={(event) => {
        if (event.shiftKey) event.preventDefault();
      }}
    >
      <Checkbox
        id={checkboxId}
        checked={selected}
        onCheckedChange={() => {
          onToggleSelected(target.id, shiftHeld.current);
          shiftHeld.current = false;
        }}
        aria-label={t("selection.select", { name: target.name })}
      />
    </span>
  ) : null;

  return (
    <li
      ref={ref}
      className={cn(
        "group/row relative flex items-center gap-2 rounded-lg px-2 text-[15px]",
        // Separators are drawn per row so a rounded fill can hide the ones it touches.
        "before:pointer-events-none before:absolute before:inset-x-0 before:top-0 before:h-px before:bg-border first:before:hidden",
        isMobile ? "min-h-16" : "min-h-15",
        !selecting &&
          "cursor-pointer hover:bg-muted/60 hover:before:opacity-0 [&:hover+li]:before:opacity-0",
        selected && "bg-muted/60 before:opacity-0",
        selected && joinsAbove && "rounded-t-none",
        selected && joinsBelow && "rounded-b-none",
        // The row under a selected block loses its top line, which the block's fill already ends.
        !selected && joinsAbove && "before:opacity-0",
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
      {checkbox}
      {depth > 0 ? (
        <span
          aria-hidden
          className="shrink-0"
          style={{
            width: `${depth * (isMobile ? DEPTH_REM.mobile : DEPTH_REM.desktop)}rem`,
          }}
        />
      ) : null}
      {isMobile || !hasFoldSlot
        ? null
        : (foldButton ?? <span aria-hidden className="size-6 shrink-0" />)}
      {selecting && showCheckbox ? (
        <label
          htmlFor={checkboxId}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 py-2"
        >
          {nameBlock}
        </label>
      ) : selecting ? (
        // oxlint-disable-next-line eslint-js/no-restricted-syntax -- a whole-row target
        <button
          type="button"
          aria-pressed={selected}
          aria-label={t("selection.select", { name: target.name })}
          onClick={() => onToggleSelected(target.id, false)}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 self-stretch rounded-md py-2 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          {nameBlock}
        </button>
      ) : (
        // oxlint-disable-next-line eslint-js/no-restricted-syntax -- a whole-row target
        <button
          type="button"
          onClick={() => actions.onEdit(target)}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 self-stretch rounded-md py-2 text-left outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          {nameBlock}
        </button>
      )}
      {isMobile ? null : (
        <span className="hidden w-32 shrink-0 text-muted-foreground lg:block">
          {hasRange ? <ItemRange target={target} /> : null}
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
          <TargetActionsMenu
            target={target}
            actions={actions}
            onSelect={compact ? () => onStartSelecting(target.id) : undefined}
          />
        </span>
      )}
    </li>
  );
}
