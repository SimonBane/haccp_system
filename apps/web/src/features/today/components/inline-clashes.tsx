"use client";

import {
  FIELD_TYPE,
  type CorrectiveInput,
  type FormDefinition,
  type FormField,
} from "@haccp/shared";
import { useTranslations } from "next-intl";
import { useAnswerFormat } from "@/features/checks/hooks/use-answer-format";
import { useOrgTimeZone } from "@/features/tenant/use-org-timezone";
import { useTodayLabels } from "../hooks/use-today-labels";
import { compareLoneAnswer, draftAsRecord } from "../lib/clash-summary";
import type { SavedRecord } from "../lib/entry-draft";
import type { InlineRow } from "../lib/inline-check";
import { ClashListPopup } from "./clash-list-popup";
import { RecordClash } from "./record-clash";

export type ClashingRow = InlineRow & { clash: SavedRecord };

type Props = {
  /** In the order of the list. */
  rows: ClashingRow[];
  definition: FormDefinition;
  field: FormField;
  labelOf: (key: string) => string;
  correctiveOf: (row: InlineRow) => CorrectiveInput;
  isLocked: boolean;
  currentUserId: string;
  todayDate: string;
  onReturnFocus: () => void;
  onSettle: (choice: { kept: string[]; replaced: string[] }) => void;
  onPutAside: () => void;
};

/** Asks about the rows someone else recorded first: one as a whole record, several as a table. */
export function InlineClashes({
  rows,
  definition,
  field,
  labelOf,
  correctiveOf,
  isLocked,
  currentUserId,
  todayDate,
  onReturnFocus,
  onSettle,
  onPutAside,
}: Props) {
  const t = useTranslations("TodayPage.clash");
  const format = useAnswerFormat();
  const labels = useTodayLabels(currentUserId, useOrgTimeZone());

  const asked = rows.map((row) => {
    const { key, checkItem } = row.check;
    return {
      key,
      checkItem,
      row,
      // What is wrong with mine is put right in its row, after it was chosen.
      canReplace: !isLocked && !row.isEmpty,
      mine: draftAsRecord(
        { definition, limits: checkItem.resolvedLimits },
        {
          values: { [field.id]: row.value },
          answerIds: row.answerIds,
          note: correctiveOf(row).note,
        },
      ),
    };
  });
  const [only, ...others] = asked;
  if (!only) return null;

  if (others.length === 0) {
    return (
      <RecordClash
        display="popup"
        checkItem={only.checkItem}
        definition={definition}
        mine={only.mine}
        differing={only.row.differing}
        currentUserId={currentUserId}
        todayDate={todayDate}
        canReplace={only.canReplace}
        onReturnFocus={onReturnFocus}
        onKeep={() => onSettle({ kept: [only.key], replaced: [] })}
        onReplace={() => onSettle({ kept: [], replaced: [only.key] })}
        onPutAside={onPutAside}
      />
    );
  }

  return (
    <ClashListPopup
      rows={asked.map(({ key, checkItem, row, canReplace, mine }) => ({
        clash: { key, recordedAt: row.clash.recordedAt, canReplace },
        label: labelOf(key),
        by: labels.who(checkItem.completedBy) || t("colleague"),
        ...compareLoneAnswer({
          definition,
          current: checkItem,
          mine,
          format: format.answers,
        }),
      }))}
      isWordy={
        field.type === FIELD_TYPE.TEXT || field.type === FIELD_TYPE.CHOICE
      }
      onReturnFocus={onReturnFocus}
      onSave={(choice) => {
        onPutAside();
        onSettle(choice);
      }}
      onClose={onPutAside}
    />
  );
}
