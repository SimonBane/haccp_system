"use client";

import type { TargetResponse } from "@haccp/shared";
import {
  ListChecksIcon,
  MapPinIcon,
  MoreHorizontalIcon,
  SquareArrowOutUpLeftIcon,
  Trash2Icon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { SelectionBar, SelectionBarButton } from "@/components/selection-bar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { TARGET_KIND_ICONS } from "@/features/targets/lib/target-kinds";

type SelectionActionsProps = {
  count: number;
  destinations: { area: TargetResponse; depth: number }[];
  canMakeStandalone: boolean;
  canDelete: boolean;
  isPending: boolean;
  allSelected: boolean;
  onMove: (areaId: string) => void;
  onMakeStandalone: () => void;
  onDelete: () => void;
  onSelectAll: () => void;
  onClear: () => void;
};

export function SelectionActions({
  count,
  destinations,
  canMakeStandalone,
  canDelete,
  isPending,
  allSelected,
  onMove,
  onMakeStandalone,
  onDelete,
  onSelectAll,
  onClear,
}: SelectionActionsProps) {
  const t = useTranslations("TargetsPage.selection");
  const AreaIcon = TARGET_KIND_ICONS.area;
  const hasMore = canMakeStandalone || !allSelected;

  return (
    <SelectionBar
      countLabel={t("count", { count })}
      label={t("toolbar")}
      clearLabel={t("clear")}
      onClear={onClear}
    >
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <SelectionBarButton
              tone="primary"
              disabled={isPending || destinations.length === 0}
            />
          }
        >
          <MapPinIcon data-icon="inline-start" />
          {t("moveTo")}
        </DropdownMenuTrigger>
        <DropdownMenuContent side="top" align="start" className="min-w-56">
          <DropdownMenuGroup>
            <DropdownMenuLabel>{t("moveToLabel", { count })}</DropdownMenuLabel>
            {destinations.map(({ area, depth }) => (
              <DropdownMenuItem
                key={area.id}
                onClick={() => onMove(area.id)}
                style={{ paddingInlineStart: `${0.5 + depth}rem` }}
              >
                <AreaIcon />
                {area.name}
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <SelectionBarButton
        tone="destructive"
        disabled={isPending || !canDelete}
        aria-label={t("deleteCount", { count })}
        onClick={onDelete}
      >
        <Trash2Icon data-icon="inline-start" />
        {/* Phones keep the icon alone so the bar fits one line. */}
        <span aria-hidden className="max-sm:hidden">
          {t("delete")}
        </span>
      </SelectionBarButton>
      {hasMore ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <SelectionBarButton
                className="text-muted-foreground"
                size="icon"
                aria-label={t("more")}
              />
            }
          >
            <MoreHorizontalIcon />
          </DropdownMenuTrigger>
          <DropdownMenuContent side="top" align="end" className="min-w-48">
            {allSelected ? null : (
              <DropdownMenuItem onClick={onSelectAll}>
                <ListChecksIcon />
                {t("selectAll")}
              </DropdownMenuItem>
            )}
            {canMakeStandalone ? (
              <DropdownMenuItem disabled={isPending} onClick={onMakeStandalone}>
                <SquareArrowOutUpLeftIcon />
                {t("makeStandalone")}
              </DropdownMenuItem>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </SelectionBar>
  );
}
