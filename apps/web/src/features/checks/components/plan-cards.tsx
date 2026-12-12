"use client";

import { FORM_APPLIES_TO, type FormAppliesTo } from "@haccp/shared";
import {
  CalendarIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  LayersIcon,
  type LucideIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import type { ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { useScheduleLabels } from "@/features/task-templates/hooks/use-schedule-labels";
import { summarizeTargetNames } from "@/features/task-templates/lib/format-targets";
import { draftTimes } from "@/features/task-templates/lib/task-draft";
import { cn } from "@/lib/utils";
import type { CheckPlan } from "../lib/check-plan";

type CardProps = {
  selected: boolean;
  hasIssues: boolean;
  /** Phone layout: a chevron into the sheet. */
  compact: boolean;
  onSelect: () => void;
};

type Line = { text: string; tone?: "todo" };

type ShellProps = CardProps & {
  icon: LucideIcon;
  title: string;
  editLabel: string;
  line: Line;
  chip?: ReactNode;
  testId: string;
};

function PlanCard({
  icon: Icon,
  title,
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

  return (
    <div
      className={cn(
        "relative flex items-center gap-3 rounded-xl bg-card shadow-xs ring-1 ring-foreground/10 transition-shadow hover:ring-foreground/20",
        compact ? "p-4" : "px-6 py-5",
        selected && "shadow-md ring-2 ring-primary hover:ring-primary",
        hasIssues && "ring-2 ring-destructive hover:ring-destructive",
      )}
      data-testid={testId}
    >
      <Button
        type="button"
        variant="ghost"
        className="absolute inset-0 z-[1] h-auto rounded-[inherit] p-0 hover:bg-transparent"
        aria-label={editLabel}
        aria-pressed={compact ? undefined : selected}
        onClick={onSelect}
      />
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted">
        <Icon className="size-4" aria-hidden />
      </span>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="font-medium">{title}</span>
        <span
          className={cn(
            "truncate text-xs tabular-nums",
            line.tone === "todo"
              ? hasIssues
                ? "text-destructive"
                : "text-primary"
              : "text-muted-foreground",
          )}
        >
          {line.text}
        </span>
      </div>
      {chip}
      {hasIssues ? (
        <CircleAlertIcon
          className="size-4 shrink-0 text-destructive"
          aria-label={t("needsAttention")}
        />
      ) : null}
      {compact ? (
        <ChevronRightIcon
          className="size-4 shrink-0 text-muted-foreground"
          aria-hidden
        />
      ) : null}
    </div>
  );
}

type WhatCardProps = CardProps & {
  appliesTo: FormAppliesTo | "";
  plan: CheckPlan;
  /** Names of the items that still exist. */
  itemNames: string[];
  published: boolean;
};

/** Who or what the check is filled in for. */
export function WhatCard({
  appliesTo,
  plan,
  itemNames,
  published,
  selected,
  hasIssues,
  compact,
  onSelect,
}: WhatCardProps) {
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
    <PlanCard
      selected={selected}
      hasIssues={hasIssues}
      compact={compact}
      onSelect={onSelect}
      icon={LayersIcon}
      title={t("title")}
      editLabel={t("edit")}
      line={summarize()}
      testId="form-builder-what-card"
    />
  );
}

type WhenCardProps = CardProps & {
  plan: CheckPlan;
  /** Live items, or 1 for a whole-location check. */
  itemCount: number;
  /** Nothing is decided yet and the check still needs a "when". */
  needsWhen: boolean;
  locationName: string;
};

/** When staff fill the check in at the active location. */
export function WhenCard({
  plan,
  itemCount,
  needsWhen,
  locationName,
  selected,
  hasIssues,
  compact,
  onSelect,
}: WhenCardProps) {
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
        text: t("summary.notScheduled", { location: locationName }),
      },
      perDay: null,
    };
  }

  const { line, perDay } = summarize();

  return (
    <PlanCard
      selected={selected}
      hasIssues={hasIssues}
      compact={compact}
      onSelect={onSelect}
      icon={CalendarIcon}
      title={t("title")}
      editLabel={t("edit")}
      line={line}
      chip={
        perDay === null ? null : (
          <Badge variant="secondary" className="relative z-0 tabular-nums">
            {t("summary.perDayChip", { count: perDay })}
          </Badge>
        )
      }
      testId="form-builder-when-card"
    />
  );
}
