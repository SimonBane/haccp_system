"use client";

import { sortScheduledTimes, type FormAppliesTo } from "@haccp/shared";
import {
  CalendarClockIcon,
  CalendarPlusIcon,
  CircleAlertIcon,
  CopyPlusIcon,
  HandIcon,
  MapPinIcon,
  PencilIcon,
  PlusIcon,
  Trash2Icon,
  type LucideIcon,
} from "lucide-react";
import { useTranslations } from "next-intl";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { DataTableRowActions } from "@/components/ui/data-table/data-table-row-actions";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "@/components/ui/empty";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { TimeChips } from "@/features/task-templates/components/time-chips";
import { useScheduleLabels } from "@/features/task-templates/hooks/use-schedule-labels";
import { windowOf } from "@/features/task-templates/lib/completion-window";
import {
  checksPerDay,
  targetsText,
} from "@/features/task-templates/lib/task-summary";
import { cn } from "@/lib/utils";
import type { ScheduleDraft } from "../lib/schedule-drafts";

type Mode = "scheduled" | "on_demand";

const MODE_ICONS: Record<Mode, LucideIcon> = {
  scheduled: CalendarClockIcon,
  on_demand: HandIcon,
};

type Props = {
  appliesTo: FormAppliesTo | null;
  onDemand: boolean;
  schedules: ScheduleDraft[];
  locationName: string;
  /** Saved schedules at other locations: they stop too if the check goes on-demand. */
  elsewhereCount: number;
  /** Saved schedules everywhere that stop once an on-demand draft is saved. */
  stoppingCount: number;
  issueKeys: ReadonlySet<string>;
  targetNames: ReadonlyMap<string, string>;
  /** The draft holds another location's schedules: they are saved or discarded before this one's are shown. */
  heldFor: string | null;
  onDiscardHeld: () => void;
  onModeChange: (onDemand: boolean) => void;
  onAdd: () => void;
  onEdit: (key: string) => void;
  onDuplicate: (key: string) => void;
  onDelete: (key: string) => void;
};

/** When a check is done: on its schedules at this location, or whenever staff need it. Changes wait for the check's save. */
export function CheckSchedule({
  appliesTo,
  onDemand,
  schedules,
  locationName,
  elsewhereCount,
  stoppingCount,
  issueKeys,
  targetNames,
  heldFor,
  onDiscardHeld,
  onModeChange,
  onAdd,
  onEdit,
  onDuplicate,
  onDelete,
}: Props) {
  const t = useTranslations("ChecksPage.schedule");
  const tTasks = useTranslations("TasksPage");
  const labels = useScheduleLabels();

  const mode: Mode = onDemand ? "on_demand" : "scheduled";

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
      <section
        aria-labelledby="check-mode-label"
        className="flex flex-col gap-3"
      >
        <h2 id="check-mode-label" className="font-semibold">
          {t("modeTitle")}
        </h2>
        <ToggleGroup
          aria-labelledby="check-mode-label"
          value={[mode]}
          onValueChange={(next) => {
            const value = next[0] as Mode | undefined;
            if (value) onModeChange(value === "on_demand");
          }}
          className="grid w-full gap-2 sm:grid-cols-2"
        >
          {(["scheduled", "on_demand"] as const).map((value) => {
            const Icon = MODE_ICONS[value];
            return (
              <ToggleGroupItem
                key={value}
                value={value}
                className={cn(
                  "group/card h-auto w-full items-start justify-start gap-3 rounded-xl border border-input bg-card p-3.5 text-left font-normal whitespace-normal",
                  "aria-pressed:border-primary aria-pressed:bg-primary/[0.04] aria-pressed:ring-1 aria-pressed:ring-primary",
                )}
              >
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted group-aria-pressed/card:bg-primary group-aria-pressed/card:text-primary-foreground">
                  <Icon aria-hidden />
                </span>
                <span className="flex flex-col gap-0.5">
                  <span className="font-medium">{t(`mode.${value}`)}</span>
                  <span className="text-xs text-muted-foreground">
                    {t(`modeHint.${value}`)}
                  </span>
                </span>
              </ToggleGroupItem>
            );
          })}
        </ToggleGroup>
      </section>

      {mode === "on_demand" ? (
        <Alert>
          <HandIcon />
          <AlertDescription>
            {stoppingCount > 0
              ? t("onDemandStops", { count: stoppingCount })
              : t("onDemandNote")}
          </AlertDescription>
        </Alert>
      ) : heldFor !== null ? (
        <Alert>
          <MapPinIcon />
          <AlertDescription className="flex flex-col items-start gap-3">
            {t("heldFor", { location: heldFor, current: locationName })}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onDiscardHeld}
            >
              {t("discardHeld")}
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        <section
          aria-labelledby="check-schedules-label"
          className="flex flex-col gap-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-col gap-0.5">
              <h2 id="check-schedules-label" className="font-semibold">
                {t("listTitle", { location: locationName })}
              </h2>
              {elsewhereCount > 0 ? (
                <p className="text-[13px] text-muted-foreground">
                  {t("elsewhere", { count: elsewhereCount })}
                </p>
              ) : null}
            </div>
            {schedules.length > 0 ? (
              <Button type="button" variant="outline" onClick={onAdd}>
                <PlusIcon data-icon="inline-start" />
                {t("add")}
              </Button>
            ) : null}
          </div>

          {schedules.length === 0 ? (
            <Empty className="rounded-xl border border-dashed">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <CalendarPlusIcon />
                </EmptyMedia>
                <EmptyTitle>{t("emptyTitle")}</EmptyTitle>
                <EmptyDescription>
                  {t("emptyDescription", { location: locationName })}
                </EmptyDescription>
              </EmptyHeader>
              <EmptyContent>
                <Button type="button" onClick={onAdd}>
                  <PlusIcon data-icon="inline-start" />
                  {t("add")}
                </Button>
              </EmptyContent>
            </Empty>
          ) : (
            <ul className="flex flex-col gap-2">
              {schedules.map((schedule) => {
                const times = sortScheduledTimes([...schedule.scheduledTimes]);
                const items = targetsText(
                  schedule.targets.map(
                    ({ targetId }) => targetNames.get(targetId) ?? "",
                  ),
                  appliesTo,
                  tTasks,
                );
                const hasIssue = issueKeys.has(schedule.key);
                return (
                  <li
                    key={schedule.key}
                    data-row-key={schedule.key}
                    className={cn(
                      "flex items-start gap-3 rounded-xl bg-card p-4 shadow-xs ring-1 ring-foreground/10",
                      hasIssue && "ring-destructive",
                    )}
                  >
                    <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                      <span className="font-medium">
                        {labels.days(schedule.weekdays)}
                      </span>
                      <TimeChips
                        times={times.length > 6 ? [labels.times(times)] : times}
                      />
                      <span className="text-[13px] text-muted-foreground">
                        {[
                          items.names,
                          labels.window(windowOf(schedule)),
                          tTasks("checksPerDay", {
                            count: checksPerDay(schedule, appliesTo),
                          }),
                        ].join(" · ")}
                      </span>
                      {hasIssue ? (
                        <span className="flex items-center gap-1.5 text-[13px] text-destructive">
                          <CircleAlertIcon className="size-4" aria-hidden />
                          {t("issue")}
                        </span>
                      ) : null}
                    </div>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() => onEdit(schedule.key)}
                    >
                      <PencilIcon data-icon="inline-start" />
                      {t("edit")}
                    </Button>
                    <DataTableRowActions
                      srLabel={t("more")}
                      actions={[
                        {
                          id: "duplicate",
                          label: t("duplicate"),
                          icon: <CopyPlusIcon />,
                          onSelect: () => onDuplicate(schedule.key),
                        },
                        {
                          id: "delete",
                          label: t("delete"),
                          role: "destructive",
                          icon: <Trash2Icon />,
                          onSelect: () => onDelete(schedule.key),
                        },
                      ]}
                    />
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
