"use client";

import { TriangleAlertIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { ComparisonRow } from "../lib/clash-summary";
import { ClashDialog } from "./clash-dialog";

/** The question beside the two answers, or over them on a phone. */
const COLUMNS =
  "grid grid-cols-2 gap-x-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_minmax(0,3fr)]";

/** About three lines of a column. */
const LONG_ANSWER = 70;

type Props = {
  title: string;
  description: string;
  /** Who saved the current record. */
  currentBy: string;
  rows: ComparisonRow[];
  /** Questions that both answered the same. */
  sameCount: number;
  canReplace: boolean;
  onReturnFocus: () => void;
  onKeep: () => void;
  onReplace: () => void;
  onClose: () => void;
};

/** Both records of one check beside each other; one of them stays as a whole. */
export function ClashPopup({
  title,
  description,
  currentBy,
  rows,
  sameCount,
  canReplace,
  onReturnFocus,
  onKeep,
  onReplace,
  onClose,
}: Props) {
  const t = useTranslations("TodayPage.clash");
  const [isExpanded, setIsExpanded] = useState(false);
  const isLong = rows.some(
    (row) =>
      row.current.text.length > LONG_ANSWER ||
      row.mine.text.length > LONG_ANSWER,
  );

  const answer = (row: ComparisonRow, side: "current" | "mine") => (
    <div
      className={cn(
        "min-w-0 wrap-anywhere tabular-nums",
        row.isReading ? "text-lg font-semibold" : "text-base",
        row[side].fails && "font-semibold text-destructive",
      )}
    >
      <span className="sr-only">{t(side)}: </span>
      <span className={cn(!isExpanded && "line-clamp-3")}>
        {row[side].fails ? (
          <TriangleAlertIcon
            aria-hidden
            className="mr-1 inline size-4 align-[-0.125em]"
          />
        ) : null}
        {row[side].text}
      </span>
    </div>
  );

  return (
    <ClashDialog
      title={title}
      description={description}
      onReturnFocus={onReturnFocus}
      onClose={onClose}
      testId="record-clash-popup"
      footer={
        <div className={COLUMNS}>
          <Button
            variant="outline"
            size="lg"
            className="max-sm:h-11 sm:col-start-2"
            onClick={onKeep}
            data-testid="clash-keep"
          >
            {t("keep")}
          </Button>
          <Button
            variant="outline"
            size="lg"
            className="max-sm:h-11"
            disabled={!canReplace}
            onClick={onReplace}
            data-testid="clash-replace"
          >
            {t("replace")}
          </Button>
        </div>
      }
    >
      <div className={cn(COLUMNS, "pb-3 text-sm")}>
        <div className="min-w-0 sm:col-start-2">
          <h3 className="font-semibold">{t("current")}</h3>
          <div className="wrap-anywhere text-muted-foreground">{currentBy}</div>
        </div>
        <div className="min-w-0">
          <h3 className="font-semibold">{t("mine")}</h3>
          <div className="text-muted-foreground">{t("notSaved")}</div>
        </div>
      </div>
      {rows.map((row) => (
        <div
          key={row.key}
          className={cn(COLUMNS, "items-baseline border-t py-2.5")}
        >
          <div className="min-w-0 text-sm wrap-anywhere text-muted-foreground max-sm:col-span-2">
            {row.label}
          </div>
          {answer(row, "current")}
          {answer(row, "mine")}
        </div>
      ))}
      {sameCount > 0 || isLong ? (
        <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-3 border-t pt-2 text-sm text-muted-foreground">
          {sameCount > 0 ? (
            <span>{t("same", { count: sameCount })}</span>
          ) : null}
          {isLong ? (
            <Button
              variant="link"
              className="px-0 max-sm:h-11 dark:text-foreground"
              aria-expanded={isExpanded}
              onClick={() => setIsExpanded((current) => !current)}
            >
              {isExpanded ? t("showLess") : t("showMore")}
            </Button>
          ) : null}
        </div>
      ) : null}
    </ClashDialog>
  );
}
