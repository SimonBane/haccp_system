"use client";

import {
  correctiveText,
  type FormDefinition,
  type TodayCheckItem,
} from "@haccp/shared";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { useAnswerFormat } from "@/features/checks/hooks/use-answer-format";
import { describeAnswers } from "@/features/checks/lib/answer-summary";
import { useOrgTimeZone } from "@/features/tenant/use-org-timezone";
import { useTodayLabels } from "../hooks/use-today-labels";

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
  isSaving: boolean;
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
  isSaving,
  canReplace,
  onKeep,
  onReplace,
}: Props) {
  const t = useTranslations("TodayPage");
  const format = useAnswerFormat();
  const labels = useTodayLabels(currentUserId, useOrgTimeZone());

  const { completedAt, completedBy, corrective, values } = checkItem;
  if (completedAt === null) return null;

  const when = labels.recordedWhen(completedAt, todayDate);
  const isMine = completedBy?.id === currentUserId;
  const name = labels.who(completedBy) || t("clash.colleague");

  const lines = describeAnswers(definition, values ?? {}, format.answers);
  const answer = definition.fields.length === 1 ? lines[0]?.text : undefined;
  const listed =
    answer === undefined
      ? lines.filter((line) => differing.includes(line.fieldId))
      : [];
  const action =
    correctiveText(corrective) ??
    (differing.length === 0 ? format.answers.empty : null);

  let sentence: string;
  if (answer === undefined) {
    sentence = isMine
      ? t("clash.yours", { when })
      : t("clash.theirs", { name, when });
  } else {
    sentence = isMine
      ? t("clash.yoursAnswer", { answer, when })
      : t("clash.theirsAnswer", { name, answer, when });
  }

  return (
    <div
      className="flex flex-col gap-3 rounded-lg border bg-muted/50 p-3 text-sm"
      data-testid="record-clash"
    >
      {/* Capped on a phone, where it sits over the fields. */}
      <div className="flex flex-col gap-1 wrap-anywhere tabular-nums max-xl:max-h-[30dvh] max-xl:overflow-y-auto">
        <p className="font-medium">{sentence}</p>
        {listed.map((line) => (
          <p key={line.fieldId}>
            <span className="text-muted-foreground">{line.label}:</span>{" "}
            {line.text}
          </p>
        ))}
        {action ? (
          <p className="text-muted-foreground">
            {t("inline.savedAction", { action })}
          </p>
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
