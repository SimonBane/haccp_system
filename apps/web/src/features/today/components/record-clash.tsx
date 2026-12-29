"use client";

import {
  checkTargetLabel,
  type FormDefinition,
  type TodayCheckItem,
} from "@haccp/shared";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { useAnswerFormat } from "@/features/checks/hooks/use-answer-format";
import { useOrgTimeZone } from "@/features/tenant/use-org-timezone";
import { useTodayLabels } from "../hooks/use-today-labels";
import type { ClashDisplay } from "../lib/clash-display";
import { clashSummary, compareRecords } from "../lib/clash-summary";
import { ClashPopup } from "./clash-popup";

/** Goes on an `aria-live` box that is always in the page: empty, it takes no room in the layout. */
export const CLASH_REGION_CLASS = "basis-full empty:absolute";

type SavedProps = {
  /** With the other record on it. */
  checkItem: TodayCheckItem;
  definition: FormDefinition;
  /** The fields we answered differently; none when only the corrective action differs. */
  differing: string[];
  currentUserId: string;
  todayDate: string;
};

type Props = SavedProps & {
  display: Exclude<ClashDisplay, null>;
  /** What the person would have recorded. */
  mine: Pick<TodayCheckItem, "values" | "corrective">;
  canReplace: boolean;
  onReturnFocus: () => void;
  onKeep: () => void;
  onReplace: () => void;
  /** The popup closed; what is still open is chosen in the form. */
  onPutAside: () => void;
};

/** Says what the other record has, or null while there is none. */
function useSavedRecord({
  checkItem,
  definition,
  differing,
  currentUserId,
  todayDate,
}: SavedProps) {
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
  const by = name ?? t("clash.colleague");
  const when = labels.recordedWhen(completedAt, todayDate);
  return {
    by,
    when,
    sentence: t(`clash.${sentence}`, { name: by, answer, when }),
    lines,
    action: action ? t("inline.savedAction", { action }) : null,
  };
}

/** In a list's row: what the other record has. The choice itself is made in the popup. */
export function ClashNote(props: SavedProps) {
  const saved = useSavedRecord(props);
  if (!saved) return null;

  return (
    <div
      className="flex flex-col gap-0.5 pb-1 text-sm wrap-anywhere tabular-nums"
      data-testid="clash-note"
    >
      <div className="font-medium">{saved.sentence}</div>
      {saved.action ? (
        <div className="text-muted-foreground">{saved.action}</div>
      ) : null}
    </div>
  );
}

/** Another record was saved first: whose answers stay is the person's choice. */
export function RecordClash({
  display,
  mine,
  canReplace,
  onReturnFocus,
  onKeep,
  onReplace,
  onPutAside,
  ...savedProps
}: Props) {
  const t = useTranslations("TodayPage");
  const format = useAnswerFormat();
  const saved = useSavedRecord(savedProps);
  if (!saved) return null;

  const { checkItem, definition, differing, currentUserId } = savedProps;

  if (display === "popup") {
    const rows = compareRecords({
      definition,
      current: checkItem,
      mine,
      differing,
      actionLabel: t("recordDialog.correctiveTitle"),
      format: format.answers,
    });
    return (
      <ClashPopup
        title={
          checkItem.completedBy?.id === currentUserId
            ? t("clash.alreadyYours")
            : t("clash.alreadyTheirs", { name: saved.by })
        }
        description={t("clash.why", {
          item: checkTargetLabel(checkItem) ?? checkItem.title,
          when: saved.when,
        })}
        currentBy={saved.by}
        rows={rows}
        sameCount={
          definition.fields.filter(
            (field) => !rows.some((row) => row.key === field.id),
          ).length
        }
        canReplace={canReplace}
        onReturnFocus={onReturnFocus}
        onKeep={onKeep}
        onReplace={() => {
          onPutAside();
          onReplace();
        }}
        onClose={onPutAside}
      />
    );
  }

  return (
    <div
      className="flex flex-col gap-3 rounded-lg border bg-muted/50 p-3 text-sm"
      data-testid="record-clash"
    >
      {/* Capped on a phone, where it sits over the fields. Not <p>: an accordion spreads those. */}
      <div className="flex flex-col gap-1 wrap-anywhere tabular-nums max-xl:max-h-[30dvh] max-xl:overflow-y-auto">
        <div className="font-medium">{saved.sentence}</div>
        {saved.lines.map((line) => (
          <div key={line.fieldId}>
            <span className="text-muted-foreground">{line.label}:</span>{" "}
            {line.text}
          </div>
        ))}
        {saved.action ? (
          <div className="text-muted-foreground">{saved.action}</div>
        ) : null}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          variant="outline"
          className="max-xl:h-11 max-xl:flex-1"
          onClick={onKeep}
          data-testid="clash-keep"
        >
          {t("clash.keep")}
        </Button>
        <Button
          variant="outline"
          disabled={!canReplace}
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
