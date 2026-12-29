"use client";

import {
  API_ERROR_CODE,
  CHECK_APPLIES_TO,
  resolveLimits,
  type AnswersInput,
  type CorrectiveInput,
  type CheckVersionSummaryMap,
  type TodayOnDemandCheck,
  type TodayOnDemandItem,
} from "@haccp/shared";
import { ChevronRightIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useState } from "react";
import { SaveError } from "@/components/save-error";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  FALLBACK_CHECK_ICON,
  CHECK_CATEGORY_ICONS,
} from "@/features/checks/lib/category-icon";
import { decimalSeparator } from "@/features/checks/lib/measurement";
import { ApiRequestError } from "@/lib/api/api-utils";
import { useApiErrorToast } from "@/lib/api/use-api-error-toast";
import { useMountedRef } from "../hooks/use-mounted-ref";
import { draftFromRecord, wasTyped } from "../lib/entry-draft";
import { draftFits, type LogDraft } from "../lib/log-entry";
import { CheckForm } from "./check-form";
import { ROW_BUTTON_CLASS, StatusTile } from "./status-tile";

type Props = {
  forms: TodayOnDemandCheck[];
  /** Every item at the location; a per-item form is logged against one of them. */
  items: TodayOnDemandItem[];
  checkVersions: CheckVersionSummaryMap;
  /** Tells staff which day and time the entry will be filed under. */
  savedNote: string;
  /** Held by the page, so a panel opened again during a save can't send a second entry. */
  isSaving: boolean;
  /** Resolves with what went wrong, or null once the entry is saved. */
  onCreate: (
    form: TodayOnDemandCheck,
    item: TodayOnDemandItem | null,
    values: AnswersInput,
    corrective?: CorrectiveInput,
  ) => Promise<Error | null>;
};

/** Picks the form, then the item for a per-item form, then fills it in. */
export function LogEntryPanel({
  forms,
  items,
  checkVersions,
  savedNote,
  isSaving,
  onCreate,
}: Props) {
  const t = useTranslations("TodayPage.logEntry");
  const tPanel = useTranslations("TodayPage.panel");
  const tChecks = useTranslations("Checks");
  const [checkId, setCheckId] = useState<string | null>(null);
  const [targetId, setTargetId] = useState<string | null>(null);
  const [hasChanged, setHasChanged] = useState(false);
  const [draft, setDraft] = useState<LogDraft | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const separator = decimalSeparator(useLocale());
  const showApiError = useApiErrorToast();
  const mountedRef = useMountedRef();

  const chosen = forms.find((item) => item.checkId === checkId) ?? null;
  const item = items.find((entry) => entry.targetId === targetId) ?? null;
  const version = chosen
    ? (checkVersions[chosen.checkVersionId] ?? null)
    : null;
  const needsTarget = chosen?.appliesTo === CHECK_APPLIES_TO.PER_ITEM;
  const target = needsTarget ? item : null;

  /** Another form or item starts blank. */
  function choose(nextCheckId: string | null, nextTargetId: string | null) {
    setCheckId(nextCheckId);
    setTargetId(nextTargetId);
    setHasChanged(false);
    setDraft(null);
    setError(null);
  }

  // A save under way says itself whether the form still fits.
  if (draft && !isSaving && !draftFits(draft, chosen, item)) {
    if (wasTyped({ ...draft, base: null })) {
      choose(null, null);
      setHasChanged(true);
    } else {
      setDraft(null);
    }
  }

  function back() {
    choose(target ? checkId : null, null);
  }

  async function submit(
    form: TodayOnDemandCheck,
    values: AnswersInput,
    corrective?: CorrectiveInput,
  ) {
    setError(null);
    const failure = await onCreate(form, target, values, corrective);
    if (!failure) {
      // This panel may still be open: "Log an entry" can be pressed during the save.
      choose(null, null);
      return;
    }
    if (!mountedRef.current) {
      showApiError(failure);
      return;
    }
    if (
      failure instanceof ApiRequestError &&
      failure.code === API_ERROR_CODE.CHECK_VERSION_CHANGED
    ) {
      // The answers no longer fit; the reload after the save brings the new form.
      choose(null, null);
    }
    setError(failure);
  }

  if (!chosen) {
    return (
      <div className="flex flex-col gap-4" data-testid="log-entry-panel">
        {forms.length > 0 ? (
          <p className="text-sm text-muted-foreground">{t("description")}</p>
        ) : null}
        {error ? (
          <div className="text-sm">
            <SaveError error={error} />
          </div>
        ) : null}
        {hasChanged || forms.length === 0 ? (
          <Alert>
            <AlertDescription>{tPanel("changed")}</AlertDescription>
          </Alert>
        ) : null}
        <ul className="divide-y overflow-hidden rounded-lg ring-1 ring-foreground/10 empty:hidden">
          {forms.map((item) => {
            const itemForm = checkVersions[item.checkVersionId];
            const Icon = itemForm
              ? CHECK_CATEGORY_ICONS[itemForm.category]
              : FALLBACK_CHECK_ICON;

            return (
              <li key={item.checkId}>
                <Button
                  variant="ghost"
                  className={ROW_BUTTON_CLASS}
                  onClick={() => choose(item.checkId, null)}
                >
                  <StatusTile icon={Icon} tone="primary" />
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span className="font-medium">{item.name}</span>
                    <span className="text-xs text-muted-foreground">
                      {itemForm
                        ? tChecks(`categories.${itemForm.category}`)
                        : null}
                    </span>
                  </span>
                  <ChevronRightIcon className="shrink-0 text-muted-foreground" />
                </Button>
              </li>
            );
          })}
        </ul>
      </div>
    );
  }

  if (needsTarget && !target) {
    return (
      <div className="flex flex-col gap-4" data-testid="log-entry-panel">
        <div>
          <h3 className="font-medium">{chosen.name}</h3>
          <p className="text-sm text-muted-foreground">
            {items.length > 0 ? t("pickItem") : t("noItems")}
          </p>
        </div>
        <ul className="divide-y overflow-hidden rounded-lg ring-1 ring-foreground/10 empty:hidden">
          {items.map((item) => (
            <li key={item.targetId}>
              <Button
                variant="ghost"
                className={ROW_BUTTON_CLASS}
                onClick={() => choose(chosen.checkId, item.targetId)}
              >
                <span className="min-w-0 flex-1 font-medium">
                  {item.targetName}
                </span>
                <ChevronRightIcon className="shrink-0 text-muted-foreground" />
              </Button>
            </li>
          ))}
        </ul>
        <div>
          <Button variant="outline" onClick={back}>
            {t("back")}
          </Button>
        </div>
      </div>
    );
  }

  const entryKey = `log-${chosen.checkId}-${target?.targetId ?? "none"}`;
  const context = version
    ? {
        definition: version.definition,
        limits: resolveLimits(version.definition, target?.limits),
        separator,
      }
    : null;

  return (
    <div className="flex flex-col gap-4" data-testid="log-entry-panel">
      <div>
        <h3 className="font-medium">
          {target ? `${chosen.name} · ${target.targetName}` : chosen.name}
        </h3>
        <p className="text-sm text-muted-foreground">{savedNote}</p>
      </div>
      {context ? (
        <CheckForm
          key={entryKey}
          entryKey={entryKey}
          form={context}
          shown={draft ?? draftFromRecord(context, null)}
          isSaving={isSaving}
          error={error}
          saveLabel={t("save")}
          secondary={
            <Button
              variant="outline"
              disabled={isSaving}
              className="max-xl:h-12"
              onClick={back}
            >
              {t("back")}
            </Button>
          }
          onChange={(next) =>
            setDraft({
              ...next,
              checkVersionId: draft?.checkVersionId ?? chosen.checkVersionId,
            })
          }
          onSubmit={(values, corrective) =>
            void submit(chosen, values, corrective)
          }
        />
      ) : null}
    </div>
  );
}
