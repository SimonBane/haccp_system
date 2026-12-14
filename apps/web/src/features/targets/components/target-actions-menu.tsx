"use client";

import type { TargetResponse } from "@haccp/shared";
import {
  CopyIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PlusIcon,
  SquareCheckIcon,
  Trash2Icon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export type TargetActions = {
  onEdit: (target: TargetResponse) => void;
  onDuplicate: (target: TargetResponse) => void;
  onDelete: (target: TargetResponse) => void;
};

export function TargetActionsMenu({
  target,
  actions,
  onAddInside,
  onSelect,
}: {
  target: TargetResponse;
  actions: TargetActions;
  /** Phones only: the row has no room for its own add button. */
  onAddInside?: () => void;
  /** Phones only: the visible way into multi-select besides a long press. */
  onSelect?: () => void;
}) {
  const t = useTranslations("TargetsPage");

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="shrink-0 text-muted-foreground max-md:size-11"
            aria-label={t("openMenu", { name: target.name })}
          >
            <MoreHorizontalIcon />
          </Button>
        }
      />
      <DropdownMenuContent align="end">
        <DropdownMenuItem onClick={() => actions.onEdit(target)}>
          <PencilIcon />
          {t("edit")}
        </DropdownMenuItem>
        {onAddInside ? (
          <DropdownMenuItem onClick={onAddInside}>
            <PlusIcon />
            {t("addInside")}
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem onClick={() => actions.onDuplicate(target)}>
          <CopyIcon />
          {t("duplicate")}
        </DropdownMenuItem>
        {onSelect ? (
          <DropdownMenuItem onClick={onSelect}>
            <SquareCheckIcon />
            {t("selectItem")}
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onClick={() => actions.onDelete(target)}
        >
          <Trash2Icon />
          {t("delete")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
