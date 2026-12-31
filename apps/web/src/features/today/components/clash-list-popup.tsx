"use client";

import { TriangleAlertIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  chooseAll,
  chooseOne,
  choiceOf,
  sortChoices,
  type Choice,
  type Choices,
  type ClashToChoose,
} from "../lib/clash-choices";
import { sharedName, type LoneAnswer } from "../lib/clash-summary";
import { ClashDialog } from "./clash-dialog";

export type ClashListRow = {
  clash: ClashToChoose;
  label: string;
  /** Who saved the current record. */
  by: string;
  current: LoneAnswer;
  mine: LoneAnswer;
};

type Props = {
  rows: ClashListRow[];
  /** Words need the room, so on a phone the item's name goes over them. */
  isWordy: boolean;
  onReturnFocus: () => void;
  onSave: (choice: { kept: string[]; replaced: string[] }) => void;
  onClose: () => void;
};

/** Several rows of a list were recorded by someone else: all are settled in one go. */
export function ClashListPopup({
  rows,
  isWordy,
  onReturnFocus,
  onSave,
  onClose,
}: Props) {
  const t = useTranslations("TodayPage.clash");
  const tToday = useTranslations("TodayPage");
  const [choices, setChoices] = useState<Choices>({});
  const [showMissing, setShowMissing] = useState(false);
  const answersBox = useRef<HTMLDivElement>(null);

  const clashes = rows.map((row) => row.clash);
  const { kept, replaced, left } = sortChoices(choices, clashes);
  const everyoneIs = sharedName(rows.map((row) => row.by));

  const columns = cn(
    "grid gap-x-2",
    isWordy
      ? "grid-cols-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)_minmax(0,3fr)]"
      : "grid-cols-[minmax(0,4fr)_minmax(0,5fr)_minmax(0,5fr)]",
  );
  const firstAnswer = isWordy ? "sm:col-start-2" : "col-start-2";

  function handleSave() {
    if (left.length === 0) {
      onSave({ kept, replaced });
      return;
    }
    setShowMissing(true);
    const index = clashes.findIndex((clash) => left.includes(clash.key));
    answersBox.current
      ?.querySelectorAll<HTMLElement>("[data-clash-row]")
      [index]?.querySelector("button")
      ?.focus();
  }

  const heading = (side: Choice, by: string, all: string) => (
    <div className={cn("min-w-0", side === "current" && firstAnswer)}>
      <h3 className="font-semibold">{t(side)}</h3>
      <div className="wrap-anywhere text-muted-foreground">{by}</div>
      <Button
        variant="link"
        className="h-auto min-h-9 px-0 text-left whitespace-normal max-sm:min-h-11 dark:text-foreground"
        onClick={() =>
          setChoices((current) => chooseAll(current, clashes, side))
        }
        data-testid={`clash-all-${side}`}
      >
        {all}
      </Button>
    </div>
  );

  const answer = (row: ClashListRow, side: Choice) => {
    const { text, fails, action } = row[side];
    const isChosen = choiceOf(choices, row.clash) === side;
    return (
      <Button
        variant={isChosen ? "default" : "outline"}
        aria-pressed={isChosen}
        disabled={side === "mine" && !row.clash.canReplace}
        className="h-auto min-h-11 w-full justify-start px-3 py-1.5 text-left whitespace-normal"
        onClick={() =>
          setChoices((current) => chooseOne(current, row.clash, side))
        }
        data-testid={`clash-pick-${side}`}
      >
        <span className="flex min-w-0 flex-col">
          <span className="sr-only">{t(side)}: </span>
          <span
            className={cn(
              "line-clamp-3 text-base font-semibold wrap-anywhere tabular-nums",
              fails && !isChosen && "text-destructive",
            )}
          >
            {fails ? (
              <TriangleAlertIcon
                aria-hidden
                className="mr-1 inline size-4 align-[-0.125em]"
              />
            ) : null}
            {text}
          </span>
          {action ? (
            <span
              className={cn(
                "line-clamp-2 text-xs font-normal wrap-anywhere",
                !isChosen && "text-muted-foreground",
              )}
            >
              {action}
            </span>
          ) : null}
        </span>
      </Button>
    );
  };

  return (
    <ClashDialog
      title={t("several", { count: rows.length })}
      description={t("chooseEach")}
      onReturnFocus={onReturnFocus}
      onClose={onClose}
      testId="clash-list-popup"
      footer={
        <div className="flex items-center justify-between gap-3">
          <span
            aria-live="polite"
            className={cn(
              "text-sm",
              showMissing && left.length > 0
                ? "text-destructive"
                : "text-muted-foreground",
            )}
          >
            {left.length > 0 ? t("left", { count: left.length }) : null}
          </span>
          <Button
            size="lg"
            className="min-w-28 max-sm:h-11"
            onClick={handleSave}
            data-testid="clash-save"
          >
            {tToday("recordDialog.save")}
          </Button>
        </div>
      }
    >
      <div className={cn(columns, "sticky top-0 z-10 bg-popover text-sm")}>
        {heading("current", everyoneIs ?? t("severalPeople"), t("keepAll"))}
        {heading("mine", t("notSaved"), t("replaceAll"))}
      </div>
      <div ref={answersBox}>
        {rows.map((row) => (
          <div
            key={row.clash.key}
            role="group"
            aria-label={row.label}
            className={cn(columns, "items-center gap-y-1 border-t py-2")}
            data-clash-row
          >
            <div
              className={cn(
                "min-w-0 text-sm font-medium wrap-break-word",
                isWordy && "max-sm:col-span-2",
              )}
            >
              {row.label}
              {everyoneIs === null ? (
                <span className="block text-xs font-normal text-muted-foreground">
                  {row.by}
                </span>
              ) : null}
              {showMissing && left.includes(row.clash.key) ? (
                <span className="block text-xs font-normal text-destructive">
                  {t("chooseOne")}
                </span>
              ) : null}
            </div>
            {answer(row, "current")}
            {answer(row, "mine")}
          </div>
        ))}
      </div>
    </ClashDialog>
  );
}
