"use client";

import { FORM_APPLIES_TO, type FormAppliesTo } from "@haccp/shared";
import { ChevronRightIcon, CircleAlertIcon, MapPinIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useId, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useScheduleLabels } from "@/features/task-templates/hooks/use-schedule-labels";
import { summarizeTargetNames } from "@/features/task-templates/lib/format-targets";
import { draftTimes } from "@/features/task-templates/lib/task-draft";
import { cn } from "@/lib/utils";
import type { CheckPlan } from "../lib/check-plan";

type RowProps = {
  selected: boolean;
  hasIssues: boolean;
  /** Phone layout: tighter padding. */
  compact: boolean;
  onSelect: () => void;
};

type Line = { text: string; tone?: "todo" };

type ShellProps = RowProps & {
  label: string;
  editLabel: string;
  line: Line;
  chip?: ReactNode;
  testId: string;
};

/** One labelled line of the check's card; the whole row opens its panel. */
function PlanRow({
  label,
  editLabel,
  line,
  chip,
  testId,
  selected,
  hasIssues,
  compact,
  onSelect,
}: ShellProps) {
  const t = useTranslations("FormsPage.builder");
  const valueId = useId();

  return (
    <div
      className={cn(
        "relative flex min-h-12 items-center gap-3 border-t transition-colors last:rounded-b-xl hover:bg-muted/50",
        compact ? "px-4 py-3" : "px-6 py-3",
        selected && "bg-primary/[0.04] ring-2 ring-primary ring-inset",
        hasIssues && "ring-2 ring-destructive ring-inset",
      )}
      data-testid={testId}
    >
      <Button
        type="button"
        variant="ghost"
        className="absolute inset-0 z-[1] h-auto rounded-[inherit] p-0 hover:bg-transparent"
        aria-label={editLabel}
        aria-describedby={valueId}
        aria-pressed={compact ? undefined : selected}
        onClick={onSelect}
      />
      {/* A phone stacks the label so the value keeps the row's full width. */}
      <span
        className={cn(
          "flex min-w-0 flex-1",
          compact ? "flex-col gap-0.5" : "items-center gap-3",
        )}
      >
        <span
          className={cn(
            "shrink-0 whitespace-nowrap text-muted-foreground",
            compact ? "text-xs" : "min-w-32 text-sm",
          )}
        >
          {label}
        </span>
        <span
          id={valueId}
          className={cn(
            "min-w-0 truncate text-sm tabular-nums",
            line.tone === "todo" &&
              (hasIssues ? "text-destructive" : "text-primary"),
          )}
        >
          {line.text}
        </span>
      </span>
      {chip}
      {hasIssues ? (
        <CircleAlertIcon
          className="size-4 shrink-0 text-destructive"
          aria-label={t("needsAttention")}
        />
      ) : null}
      <ChevronRightIcon
        className="size-4 shrink-0 text-muted-foreground"
        aria-hidden
      />
    </div>
  );
}

/** Marks the rows below as this location's, for an organisation with several. */
export function LocationStrip({
  locationName,
  elsewhere,
  compact,
}: {
  locationName: string;
  /** The check also has schedules at other locations. */
  elsewhere: boolean;
  compact: boolean;
}) {
  const t = useTranslations("ChecksPage.plan");

  return (
    <div
      className={cn(
        "flex items-center gap-1.5 border-t bg-muted/50 py-2 text-xs text-muted-foreground",
        compact ? "px-4" : "px-6",
      )}
    >
      <MapPinIcon className="size-3.5 shrink-0" aria-hidden />
      <span className="truncate">
        {locationName}
        {elsewhere ? ` · ${t("elsewhere")}` : null}
      </span>
    </div>
  );
}

type WhatRowProps = RowProps & {
  appliesTo: FormAppliesTo | "";
  plan: CheckPlan;
  /** Names of the items that still exist. */
  itemNames: string[];
  published: boolean;
};

/** Who or what the check is filled in for. */
export function WhatRow({
  appliesTo,
  plan,
  itemNames,
  published,
  selected,
  hasIssues,
  compact,
  onSelect,
}: WhatRowProps) {
  const t = useTranslations("ChecksPage.plan.what");
  const tTasks = useTranslations("TasksPage");

  function summarize(): Line {
    if (appliesTo === "") {
      return { text: t("summary.undecided"), tone: "todo" };
    }
    if (appliesTo === FORM_APPLIES_TO.LOCATION) {
      return { text: t("summary.location") };
    }
    if (plan.when === "on_demand") return { text: t("summary.anyItem") };
    if (itemNames.length > 0) {
      return {
        text: t("summary.items", {
          count: itemNames.length,
          names:
            summarizeTargetNames(itemNames, (count) =>
              tTasks("moreTargets", { count }),
            ) ?? "",
        }),
      };
    }
    if (plan.when === "scheduled" || !published) {
      return { text: t("summary.noItems"), tone: "todo" };
    }
    return { text: t("summary.kindOnly") };
  }

  return (
    <PlanRow
      selected={selected}
      hasIssues={hasIssues}
      compact={compact}
      onSelect={onSelect}
      label={t("title")}
      editLabel={t("edit")}
      line={summarize()}
      testId="form-builder-what-row"
    />
  );
}

type WhenRowProps = RowProps & {
  plan: CheckPlan;
  /** Live items, or 1 for a whole-location check. */
  itemCount: number;
  /** Nothing is decided yet and the check still needs a "when". */
  needsWhen: boolean;
  /** Null when the organisation has a single location. */
  locationName: string | null;
};

/** When staff fill the check in at the active location. */
export function WhenRow({
  plan,
  itemCount,
  needsWhen,
  locationName,
  selected,
  hasIssues,
  compact,
  onSelect,
}: WhenRowProps) {
  const t = useTranslations("ChecksPage.plan.when");
  const labels = useScheduleLabels();
  const { draft } = plan;
  const times = draftTimes(draft);

  function summarize(): { line: Line; perDay: number | null } {
    if (plan.when === "on_demand") {
      return { line: { text: t("summary.onDemand") }, perDay: null };
    }
    if (plan.when === "scheduled") {
      if (draft.weekdays.length > 0 && times.length > 0) {
        return {
          line: {
            text: `${labels.days(draft.weekdays)} · ${labels.times(times, 3)}`,
          },
          perDay: times.length * itemCount || null,
        };
      }
      return {
        line: { text: t("summary.incomplete"), tone: "todo" },
        perDay: null,
      };
    }
    if (needsWhen) {
      return {
        line: { text: t("summary.undecided"), tone: "todo" },
        perDay: null,
      };
    }
    return {
      line: {
        text:
          locationName === null
            ? t("summary.notScheduled")
            : t("summary.notScheduledAt", { location: locationName }),
      },
      perDay: null,
    };
  }

  const { line, perDay } = summarize();

  return (
    <PlanRow
      selected={selected}
      hasIssues={hasIssues}
      compact={compact}
      onSelect={onSelect}
      label={t("title")}
      editLabel={t("edit")}
      line={line}
      chip={
        perDay === null ? null : (
          <Badge variant="secondary" className="relative z-0 tabular-nums">
            {t("summary.perDayChip", { count: perDay })}
          </Badge>
        )
      }
      testId="form-builder-when-row"
    />
  );
}
