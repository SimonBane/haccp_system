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

const ITEM_CLASS =
  "min-h-10 cursor-pointer gap-3 rounded-lg border-2 border-transparent px-3 md:min-h-10 md:py-2 focus:border-primary/60 data-[variant=destructive]:focus:border-destructive/40";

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
  /** Rows without a checkbox (phones, narrow pages): the visible way into multi-select. */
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
      <DropdownMenuContent align="end" className="min-w-52 rounded-xl p-2">
        <DropdownMenuItem
          className={ITEM_CLASS}
          onClick={() => actions.onEdit(target)}
        >
          <PencilIcon />
          {t("edit")}
        </DropdownMenuItem>
        {onAddInside ? (
          <DropdownMenuItem className={ITEM_CLASS} onClick={onAddInside}>
            <PlusIcon />
            {t("addInside")}
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem
          className={ITEM_CLASS}
          onClick={() => actions.onDuplicate(target)}
        >
          <CopyIcon />
          {t("duplicate")}
        </DropdownMenuItem>
        {onSelect ? (
          <DropdownMenuItem className={ITEM_CLASS} onClick={onSelect}>
            <SquareCheckIcon />
            {t("selectItem")}
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuSeparator className="mx-1 my-1.5" />
        <DropdownMenuItem
          className={ITEM_CLASS}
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
