"use client";

import { CalendarIcon, Clock3Icon, MousePointerClickIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { WhenFields } from "@/features/task-templates/components/builder/when-fields";
import { WindowFields } from "@/features/task-templates/components/builder/window-fields";
import {
  draftTimes,
  type TaskDraft,
} from "@/features/task-templates/lib/task-draft";
import { cn } from "@/lib/utils";
import type { CheckPlan, CheckWhen, PlanIssues } from "../lib/check-plan";
import { ChoiceCards } from "./choice-cards";

type WhenPanelProps = {
  idPrefix: string;
  plan: CheckPlan;
  /** 1 for a whole-location check. */
  itemCount: number;
  /** Null until issues are being shown. */
  issues: PlanIssues | null;
  published: boolean;
  locationName: string;
  layout: "desktop" | "mobile";
  onWhenChange: (when: Exclude<CheckWhen, "">) => void;
  onDraftChange: (patch: Partial<TaskDraft>) => void;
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
    <div className="flex flex-col gap-5">
      <div className="flex items-center gap-3">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
          <CalendarIcon className="size-4" aria-hidden />
        </span>
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 className="font-medium">{t("title")}</h2>
          <span className="text-xs text-muted-foreground">
            {t("subtitle", { location: locationName })}
          </span>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <ChoiceCards
          label={t("title")}
          value={plan.when}
          invalid={issues?.when === "undecided"}
          options={[
            {
              value: "on_demand",
              icon: MousePointerClickIcon,
              title: t("options.on_demand.title"),
              hint: t("options.on_demand.hint"),
            },
            {
              value: "scheduled",
              icon: Clock3Icon,
              title: t("options.scheduled.title"),
              hint: t("options.scheduled.hint"),
            },
          ]}
          onChange={onWhenChange}
        />
        {issues?.when === "undecided" ? (
          <p role="alert" className="text-sm text-destructive">
            {t("required")}
          </p>
        ) : null}
      </div>

      {plan.when === "scheduled" ? (
        <>
          <WhenFields
            idPrefix={idPrefix}
            draft={draft}
            onChange={onDraftChange}
            daysError={issues?.when === "days"}
            timesError={issues?.when === "times"}
            layout="mobile"
          />

          <div className="flex items-center gap-3 rounded-xl border px-3.5 py-3">
            <label
              htmlFor={`${idPrefix}-window`}
              className="flex flex-1 cursor-pointer flex-col gap-0.5"
            >
              <span className="text-sm font-medium">{t("window")}</span>
              <span className="text-[13px] text-muted-foreground">
                {draft.windowOn ? t("windowOn") : t("windowOff")}
              </span>
            </label>
            <Switch
              id={`${idPrefix}-window`}
              checked={draft.windowOn}
              onCheckedChange={(windowOn) => onDraftChange({ windowOn })}
            />
          </div>
          {draft.windowOn ? (
            <WindowFields
              idPrefix={idPrefix}
              draft={draft}
              times={times}
              onChange={onDraftChange}
              layout="mobile"
            />
          ) : null}

          <div className="flex items-center justify-between gap-3 border-t pt-4 text-sm">
            <span className="text-muted-foreground tabular-nums">
              {perDay > 0
                ? t("perDay", { count: perDay, location: locationName })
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
        </>
      ) : null}
    </div>
  );
}
