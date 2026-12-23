"use client";

import { CalendarClockIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { Reveal } from "@/components/reveal";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import { SwitchCard } from "@/features/checks/components/builder/switch-card";
import { WhenFields } from "@/features/checks/components/builder/when-fields";
import { WindowFields } from "@/features/checks/components/builder/window-fields";
import {
  draftTimes,
  type ScheduleDraft,
} from "@/features/checks/lib/schedule-draft";
import { cn } from "@/lib/utils";
import type { CheckPlan, CheckWhen, PlanIssues } from "../lib/check-plan";
import { ChoiceRow } from "./choice-row";

type WhenPanelProps = {
  idPrefix: string;
  plan: CheckPlan;
  /** 1 for a whole-location check. */
  itemCount: number;
  /** Null until issues are being shown. */
  issues: PlanIssues | null;
  published: boolean;
  /** Null when the organisation has a single location. */
  locationName: string | null;
  layout: "desktop" | "mobile";
  onWhenChange: (when: Exclude<CheckWhen, "">) => void;
  onDraftChange: (patch: Partial<ScheduleDraft>) => void;
  onRemove: () => void;
};

/** Edits when staff fill the check in at this location: whenever needed, or on days and times. */
export function WhenPanel({
  idPrefix,
  plan,
  itemCount,
  issues,
  published,
  locationName,
  layout,
  onWhenChange,
  onDraftChange,
  onRemove,
}: WhenPanelProps) {
  const t = useTranslations("ChecksPage.plan.when");
  const { draft } = plan;
  const times = draftTimes(draft);
  const perDay = times.length * itemCount;

  return (
    <div className="flex flex-col">
      <div className="flex flex-col gap-5">
        {/* The sheet's own title names the panel on a phone. */}
        {layout === "mobile" ? null : (
          <div className="flex items-center gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
              <CalendarClockIcon className="size-4" aria-hidden />
            </span>
            <div className="flex min-w-0 flex-col gap-0.5">
              <h2 className="font-medium">{t("title")}</h2>
              <span className="text-xs text-muted-foreground">
                {locationName === null
                  ? t("subtitle")
                  : t("subtitleAt", { location: locationName })}
              </span>
            </div>
          </div>
        )}

        <div className="flex flex-col gap-2">
          <ChoiceRow
            label={t("title")}
            value={plan.when}
            invalid={issues?.when === "undecided"}
            compact={layout === "mobile"}
            options={[
              {
                value: "on_demand",
                title: t("options.on_demand.title"),
              },
              {
                value: "scheduled",
                title: t("options.scheduled.title"),
              },
            ]}
            onChange={onWhenChange}
          />
          {issues?.when === "undecided" ? (
            <FieldError errors={[{ message: t("required") }]} />
          ) : null}
        </div>
      </div>

      <Reveal
        open={plan.when === "scheduled"}
        className="flex flex-col gap-5 pt-5"
      >
        <WhenFields
          idPrefix={idPrefix}
          draft={draft}
          onChange={onDraftChange}
          daysError={issues?.when === "days"}
          timesError={issues?.when === "times"}
          locationName={locationName}
          layout="mobile"
        />

        <SwitchCard
          id={`${idPrefix}-window`}
          label={t("window")}
          description={draft.windowOn ? t("windowOn") : t("windowOff")}
          checked={draft.windowOn}
          onCheckedChange={(windowOn) =>
            onDraftChange({ windowOn, opensBefore: null, dueAfter: null })
          }
        >
          <WindowFields
            idPrefix={idPrefix}
            draft={draft}
            times={times}
            showErrors={issues?.window !== undefined}
            onChange={onDraftChange}
          />
        </SwitchCard>

        <div className="flex items-center justify-between gap-3 border-t pt-4 text-sm">
          <span className="text-muted-foreground tabular-nums">
            {perDay > 0
              ? locationName === null
                ? t("perDay", { count: perDay })
                : t("perDayAt", { count: perDay, location: locationName })
              : t("nothingYet")}
          </span>
          {published ? (
            <Button
              type="button"
              variant="link"
              className={cn("h-auto p-0", layout === "mobile" && "min-h-11")}
              onClick={onRemove}
            >
              {t("remove")}
            </Button>
          ) : null}
        </div>
      </Reveal>
    </div>
  );
}
