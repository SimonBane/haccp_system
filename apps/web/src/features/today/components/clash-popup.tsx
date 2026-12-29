"use client";

import { UserCheckIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef } from "react";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { ComparisonRow } from "../lib/clash-summary";

type Props = {
  title: string;
  description: string;
  /** Who saved the current record. */
  currentBy: string;
  rows: ComparisonRow[];
  canReplace: boolean;
  onKeep: () => void;
  onReplace: () => void;
  /** Escape: nothing is chosen. */
  onClose: () => void;
};

/** Both records beside each other, each above the button that keeps it. */
export function ClashPopup({
  title,
  description,
  currentBy,
  rows,
  canReplace,
  onKeep,
  onReplace,
  onClose,
}: Props) {
  const t = useTranslations("TodayPage.clash");
  const popup = useRef<HTMLDivElement>(null);
  const [first] = rows;
  // A lone reading is the whole choice, so it is shown large and needs no label.
  const isLone = rows.length === 1;

  const column = (side: "current" | "mine") => (
    <div className="row-span-full grid min-w-0 grid-rows-subgrid gap-y-4 rounded-lg border p-4">
      <div className="min-w-0 text-sm">
        <h3 className="font-semibold">{t(side)}</h3>
        <div className="wrap-anywhere text-muted-foreground">
          {side === "current" ? currentBy : t("notSaved")}
        </div>
      </div>
      {rows.map((row) => (
        <div key={row.key} className="min-w-0">
          {isLone ? null : (
            <div className="text-sm text-muted-foreground">{row.label}</div>
          )}
          <div
            className={cn(
              "font-semibold wrap-anywhere tabular-nums",
              row === first ? "text-2xl" : "text-base",
              row[side].fails && "text-destructive",
            )}
          >
            {row[side].text}
          </div>
        </div>
      ))}
    </div>
  );

  return (
    <AlertDialog open onOpenChange={(open) => !open && onClose()}>
      {/* Not a button: an Enter meant for the next reading would choose. */}
      <AlertDialogContent
        ref={popup}
        initialFocus={popup}
        data-testid="record-clash-popup"
      >
        <div className="flex items-start gap-4">
          <span
            aria-hidden
            className="flex size-12 shrink-0 items-center justify-center rounded-full bg-warning text-warning-foreground"
          >
            <UserCheckIcon className="size-6" />
          </span>
          <div className="flex min-w-0 flex-col gap-1.5">
            <AlertDialogTitle className="text-xl font-semibold wrap-anywhere">
              {title}
            </AlertDialogTitle>
            <AlertDialogDescription className="text-base wrap-anywhere text-foreground">
              {description}
            </AlertDialogDescription>
          </div>
        </div>
        <div
          className="grid max-h-[50dvh] grid-cols-2 gap-x-3 overflow-y-auto"
          style={{ gridTemplateRows: `repeat(${rows.length + 1}, auto)` }}
        >
          {column("current")}
          {column("mine")}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <Button
            variant="outline"
            size="lg"
            onClick={onKeep}
            data-testid="clash-keep"
          >
            {t("keep")}
          </Button>
          <Button
            size="lg"
            disabled={!canReplace}
            onClick={onReplace}
            data-testid="clash-replace"
          >
            {t("replace")}
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
