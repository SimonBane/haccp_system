"use client";

import { type MeasurementField, type TargetResponse } from "@haccp/shared";
import {
  ChevronDownIcon,
  ChevronRightIcon,
  ChevronsDownUpIcon,
  ChevronsUpDownIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, useMemo, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { SearchInput } from "@/components/ui/search-input";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { limitChipClass } from "@/features/checks/components/limit-chip";
import { useAnswerFormat } from "@/features/checks/hooks/use-answer-format";
import { TARGET_KIND_ICONS } from "@/features/targets/lib/target-kinds";
import { cn } from "@/lib/utils";
import {
  buildChecklist,
  searchChecklist,
  setSelected,
  toggleSelected,
} from "../lib/item-checklist";

type ItemChecklistProps = {
  /** Every item at the location. */
  targets: TargetResponse[];
  selectedIds: readonly string[];
  fields: MeasurementField[];
  invalid: boolean;
  layout: "desktop" | "mobile";
  onChange: (targetIds: string[]) => void;
};

/** Every item at the location as one checklist: rooms fold away, and ticking a room alone never ticks what is in it. */
export function ItemChecklist({
  targets,
  selectedIds,
  fields,
  invalid,
  layout,
  onChange,
}: ItemChecklistProps) {
  const t = useTranslations("ChecksPage.plan.what.items");
  const format = useAnswerFormat();
  const listId = useId();
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const isMobile = layout === "mobile";

  const checklist = useMemo(() => buildChecklist(targets), [targets]);
  const matches = useMemo(
    () => searchChecklist(checklist, query),
    [checklist, query],
  );
  const selected = new Set(selectedIds);
  const searching = query.trim().length > 0;
  const foldable = checklist.rooms.filter(({ items }) => items.length > 0);
  const someOpen = foldable.some(({ room }) => open.has(room.id));

  const toggle = (id: string) => onChange(toggleSelected(selectedIds, id));
  const setOpenRoom = (id: string, next: boolean) =>
    setOpen((current) => {
      const copy = new Set(current);
      if (next) copy.add(id);
      else copy.delete(id);
      return copy;
    });

  /** Only an item's own range is worth a chip: the check's default is the same on every row. */
  const ownRange = (target: TargetResponse) => {
    const parts = fields.flatMap((field) => {
      const limits = target.limits[field.parameter];
      const text = limits ? format.limits(limits, field.unit) : null;
      if (!text) return [];
      return [fields.length > 1 ? `${field.label} ${text}` : text];
    });
    return parts.length > 0 ? parts.join(" · ") : null;
  };

  const row = ({
    target,
    nested = false,
    top = false,
    spacer = false,
    expand,
    suffix,
    trailing,
  }: {
    target: TargetResponse;
    nested?: boolean;
    /** A room or an item in no room: the list's own level, bold and marked by kind. */
    top?: boolean;
    /** Keeps names in line with rooms' chevrons. */
    spacer?: boolean;
    /** A room with something in it: the row folds it, and only the checkbox selects. */
    expand?: { open: boolean; controls: string; onToggle: () => void };
    suffix?: string;
    trailing?: ReactNode;
  }) => {
    const checkboxId = `${listId}-${target.id}`;
    const range = ownRange(target);
    const KindIcon = TARGET_KIND_ICONS[target.kind];
    const slot = isMobile ? "size-9" : "size-6";
    const name = (
      <>
        {top ? (
          <KindIcon
            aria-hidden
            className="size-4 shrink-0 self-center text-muted-foreground"
          />
        ) : null}
        <span className={cn("truncate", top && "font-medium")}>
          {target.name}
        </span>
        {suffix ? (
          <span className="shrink-0 truncate text-xs text-muted-foreground">
            · {suffix}
          </span>
        ) : null}
      </>
    );
    return (
      <li
        key={target.id}
        className={cn(
          "flex items-center gap-2 rounded-lg pe-1 hover:bg-muted/50",
          isMobile ? "min-h-11 text-[15px]" : "min-h-9 text-sm",
          nested ? (isMobile ? "ps-13" : "ps-10") : "ps-2",
        )}
      >
        <Checkbox
          id={checkboxId}
          checked={selected.has(target.id)}
          onCheckedChange={() => toggle(target.id)}
          aria-label={expand ? target.name : undefined}
          aria-invalid={invalid || undefined}
        />
        {expand ? (
          <Button
            type="button"
            variant="ghost"
            className={cn(
              "h-auto min-w-0 flex-1 justify-start self-stretch border-0 p-0 font-normal hover:bg-transparent aria-expanded:bg-transparent dark:hover:bg-transparent [&>span]:min-w-0",
              isMobile && "text-[15px]",
            )}
            aria-expanded={expand.open}
            aria-controls={expand.controls}
            aria-label={t(expand.open ? "collapseRoom" : "expandRoom", {
              name: target.name,
            })}
            onClick={expand.onToggle}
          >
            {/* Button's own wrapper spaces children by 6px; this keeps the 8px of plain rows. */}
            <span className="flex min-w-0 items-center gap-2">
              <span
                aria-hidden
                className={cn(
                  "grid shrink-0 place-items-center text-muted-foreground",
                  slot,
                )}
              >
                {expand.open ? <ChevronDownIcon /> : <ChevronRightIcon />}
              </span>
              <span className="flex min-w-0 items-baseline gap-1.5">
                {name}
              </span>
            </span>
          </Button>
        ) : (
          <>
            {spacer ? (
              <span aria-hidden className={cn("shrink-0", slot)} />
            ) : null}
            <label
              htmlFor={checkboxId}
              className="flex min-w-0 flex-1 cursor-pointer items-baseline gap-1.5 self-stretch py-2"
            >
              {name}
            </label>
          </>
        )}
        {range ? (
          <span
            className={cn(limitChipClass("own"), "h-6 rounded-md px-2 text-xs")}
            title={t("ownRange", { limits: range })}
          >
            {range}
          </span>
        ) : null}
        {trailing}
      </li>
    );
  };

  const browseRows = [
    ...checklist.rooms.flatMap(({ room, items }) => {
      const isOpen = open.has(room.id);
      const ids = [room.id, ...items.map((item) => item.id)];
      const allChosen = ids.every((id) => selected.has(id));
      const groupId = `${listId}-${room.id}-items`;
      const trailing =
        items.length > 0 && isOpen ? (
          <Button
            type="button"
            variant="ghost"
            size={isMobile ? "sm" : "xs"}
            className="text-primary"
            aria-label={t(allChosen ? "clearIn" : "selectAllIn", {
              name: room.name,
            })}
            onClick={() => onChange(setSelected(selectedIds, ids, !allChosen))}
          >
            {t(allChosen ? "clear" : "selectAll")}
          </Button>
        ) : null;
      return [
        row({
          target: room,
          top: true,
          spacer: items.length === 0,
          expand:
            items.length > 0
              ? {
                  open: isOpen,
                  controls: groupId,
                  onToggle: () => setOpenRoom(room.id, !isOpen),
                }
              : undefined,
          trailing,
        }),
        isOpen ? (
          <li key={`${room.id}-items`}>
            <ul id={groupId} aria-label={room.name} className="flex flex-col">
              {items.map((item) => row({ target: item, nested: true }))}
            </ul>
          </li>
        ) : null,
      ];
    }),
    ...checklist.loose.map((target) =>
      row({ target, top: true, spacer: true }),
    ),
  ];

  if (targets.length === 0) {
    return (
      <p className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
        {t("empty")}
      </p>
    );
  }

  const expandLabel = t(someOpen ? "collapseAll" : "expandAll");

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2">
        <SearchInput
          value={query}
          onSearch={setQuery}
          placeholder={t("search")}
          aria-label={t("search")}
          className="w-auto min-w-0 flex-1"
        />
        {/* Results are a flat list, so there is nothing to fold while searching. */}
        {foldable.length > 0 && !searching ? (
          <Tooltip>
            <TooltipTrigger
              render={
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  className="size-(--control-h) shrink-0"
                  aria-label={expandLabel}
                  onClick={() =>
                    setOpen(
                      someOpen
                        ? new Set()
                        : new Set(foldable.map(({ room }) => room.id)),
                    )
                  }
                />
              }
            >
              {someOpen ? (
                <ChevronsDownUpIcon className="text-muted-foreground" />
              ) : (
                <ChevronsUpDownIcon className="text-muted-foreground" />
              )}
            </TooltipTrigger>
            <TooltipContent>{expandLabel}</TooltipContent>
          </Tooltip>
        ) : null}
      </div>

      {searching ? (
        matches.length > 0 ? (
          <ul aria-label={t("results")} className="flex flex-col">
            {matches.map(({ target, room }) =>
              row({ target, top: room === null, suffix: room?.name }),
            )}
          </ul>
        ) : (
          <p className="px-3 py-6 text-center text-sm text-muted-foreground">
            {t("noMatch", { query: query.trim() })}
          </p>
        )
      ) : (
        <ul aria-label={t("label")} className="flex flex-col">
          {browseRows}
        </ul>
      )}
    </div>
  );
}
