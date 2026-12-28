"use client";

import type { FormDefinition, TodayCheckItem } from "@haccp/shared";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { useAnswerFormat } from "@/features/checks/hooks/use-answer-format";
import { useOrgTimeZone } from "@/features/tenant/use-org-timezone";
import { useTodayLabels } from "../hooks/use-today-labels";
import { clashSummary } from "../lib/clash-summary";

/** Goes on an `aria-live` box that is always in the page: empty, it takes no room in the layout. */
export const CLASH_REGION_CLASS = "basis-full empty:absolute";

type Props = {
  /** With the other record on it. */
  checkItem: TodayCheckItem;
  definition: FormDefinition;
  /** The fields we answered differently; none when only the corrective action differs. */
  differing: string[];
  currentUserId: string;
  todayDate: string;
  /** Other rows of the list are being saved. */
  isSaving?: boolean;
  canReplace: boolean;
  onKeep: () => void;
  onReplace: () => void;
};

/** Another record was saved first: whose answers stay is the person's choice. */
export function RecordClash({
  checkItem,
  definition,
  differing,
  currentUserId,
  todayDate,
  isSaving = false,
  canReplace,
  onKeep,
  onReplace,
}: Props) {
  const t = useTranslations("TodayPage");
  const format = useAnswerFormat();
  const labels = useTodayLabels(currentUserId, useOrgTimeZone());

  const { completedAt } = checkItem;
  if (completedAt === null) return null;

  const { sentence, name, answer, lines, action } = clashSummary({
    checkItem,
    definition,
    differing,
    currentUserId,
    name: labels.who(checkItem.completedBy),
    format: format.answers,
  });

  return (
    <div
      className="flex flex-col gap-3 rounded-lg border bg-muted/50 p-3 text-sm"
      data-testid="record-clash"
    >
      {/* Capped on a phone, where it sits over the fields. Not <p>: an accordion spreads those. */}
      <div className="flex flex-col gap-1 wrap-anywhere tabular-nums max-xl:max-h-[30dvh] max-xl:overflow-y-auto">
        <div className="font-medium">
          {t(`clash.${sentence}`, {
            name: name ?? t("clash.colleague"),
            answer,
            when: labels.recordedWhen(completedAt, todayDate),
          })}
        </div>
        {lines.map((line) => (
          <div key={line.fieldId}>
            <span className="text-muted-foreground">{line.label}:</span>{" "}
            {line.text}
          </div>
        ))}
        {action ? (
          <div className="text-muted-foreground">
            {t("inline.savedAction", { action })}
          </div>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          disabled={isSaving}
          className="max-xl:h-11 max-xl:flex-1"
          onClick={onKeep}
          data-testid="clash-keep"
        >
          {t("clash.keep")}
        </Button>
        <Button
          variant="outline"
          disabled={isSaving || !canReplace}
          className="max-xl:h-11 max-xl:flex-1"
          onClick={onReplace}
          data-testid="clash-replace"
        >
          {t("clash.replace")}
        </Button>
      </div>
    </div>
  );
}
