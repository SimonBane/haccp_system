"use client";

import type { CheckVersionSummary } from "@haccp/shared";
import { checkTargetLabel } from "@haccp/shared";
import { CheckIcon, CircleAlertIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Badge } from "@/components/ui/badge";
import { useAnswerFormat } from "@/features/checks/hooks/use-answer-format";
import { primaryMeasurement } from "@/features/checks/lib/answer-summary";
import { CHECK_CATEGORY_ICONS } from "@/features/checks/lib/category-icon";
import { decimalSeparator } from "@/features/checks/lib/measurement";
import { cn } from "@/lib/utils";
import type { HeldAnswers } from "../lib/held-answers";
import { afterSaving, clashingKeys, firstOpen } from "../lib/item-order";
import type { TodayGroup } from "../lib/today-day";
import { HeldCheckForm } from "./held-check-form";
import { StatusTile } from "./status-tile";

type Props = {
  group: TodayGroup;
  form: CheckVersionSummary;
  answers: HeldAnswers;
  currentUserId: string;
  todayDate: string;
  onComplete: () => void;
};

/** Several items sharing a longer form: each opens on its own, in whatever order suits the walk round. */
export function ItemChecks({
  group,
  form,
  answers,
  currentUserId,
  todayDate,
  onComplete,
}: Props) {
  const t = useTranslations("TodayPage");
  const format = useAnswerFormat();
  const clashing = clashingKeys(
    group,
    form.definition,
    decimalSeparator(format.locale),
    answers,
  );
  const [openKey, setOpenKey] = useState<string | null>(() =>
    firstOpen(group, clashing),
  );

  // Read once a save has ended: colleagues may have filled in items meanwhile.
  const newest = useRef({ group, saving: answers.saving, clashing });
  useEffect(() => {
    newest.current = { group, saving: answers.saving, clashing };
  });

  function handleSaved(savedKey: string) {
    const latest = newest.current;
    const { next, isComplete, saving } = afterSaving(
      latest.group,
      latest,
      savedKey,
    );
    newest.current = { ...latest, saving };
    // Another item opened during the save stays open.
    setOpenKey((current) => (current === savedKey ? next : current));
    if (isComplete) onComplete();
  }

  /** Nothing was saved, so without an unfinished item this one stays open. */
  function handleTheirsShown(key: string) {
    const { next } = afterSaving(
      group,
      { saving: answers.saving, clashing },
      key,
    );
    setOpenKey(next ?? key);
  }

  const CategoryIcon = CHECK_CATEGORY_ICONS[form.category];

  return (
    <div className="flex flex-col gap-3" data-testid="item-checks">
      <Accordion
        value={openKey ? [openKey] : []}
        onValueChange={(next: unknown[]) => {
          const last = next[next.length - 1];
          setOpenKey(typeof last === "string" ? last : null);
        }}
        className="overflow-hidden rounded-lg ring-1 ring-foreground/10"
      >
        {group.checks.map((check) => {
          const { checkItem } = check;
          const isOpen = openKey === check.key;
          const reading = primaryMeasurement(checkItem.values);
          // The limits show beside each reading once the item is open.
          const sub =
            checkItem.area && checkItem.area.id !== checkItem.targetId
              ? checkItem.area.name
              : null;
          const hasNext = firstOpen(group, clashing, check.key) !== null;

          return (
            <AccordionItem
              key={check.key}
              value={check.key}
              data-testid="item-check"
            >
              <AccordionTrigger
                className={cn(
                  "min-h-14 items-center gap-3.5 rounded-none px-4 py-2 hover:bg-muted/60 hover:no-underline",
                  isOpen &&
                    "bg-primary/10 hover:bg-primary/10 dark:bg-primary/20",
                )}
              >
                {check.isDone ? (
                  <StatusTile
                    icon={check.isDeviation ? CircleAlertIcon : CheckIcon}
                    tone={check.isDeviation ? "destructive" : "success"}
                  />
                ) : (
                  <StatusTile icon={CategoryIcon} tone="muted" />
                )}
                <span className="flex min-w-0 flex-1 flex-col">
                  <span>{checkTargetLabel(checkItem) ?? group.title}</span>
                  {sub ? (
                    <span className="text-xs font-normal text-muted-foreground tabular-nums">
                      {sub}
                    </span>
                  ) : null}
                </span>
                {!isOpen && clashing.has(check.key) ? (
                  <Badge variant="warning" data-testid="clash-waiting">
                    {t("clash.choose")}
                  </Badge>
                ) : null}
                {check.isDone && reading ? (
                  <span
                    className={cn(
                      "font-semibold tabular-nums",
                      reading.fails ? "text-destructive" : "text-success",
                    )}
                  >
                    {format.measurement(reading.value ?? 0, reading.unit)}
                  </span>
                ) : null}
              </AccordionTrigger>
              <AccordionContent className="px-4 pt-3 pb-5">
                <HeldCheckForm
                  groupKey={group.key}
                  check={check}
                  definition={form.definition}
                  answers={answers}
                  currentUserId={currentUserId}
                  todayDate={todayDate}
                  saveLabel={
                    hasNext ? t("items.saveNext") : t("recordDialog.save")
                  }
                  disabled={check.status === "upcoming"}
                  onSaved={() => handleSaved(check.key)}
                  onTheirsShown={() => handleTheirsShown(check.key)}
                />
              </AccordionContent>
            </AccordionItem>
          );
        })}
      </Accordion>
      <p className="text-xs text-muted-foreground">{t("items.anyOrder")}</p>
    </div>
  );
}
