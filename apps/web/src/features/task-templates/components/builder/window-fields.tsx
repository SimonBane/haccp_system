"use client";

import { Clock3Icon, TriangleAlertIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useScheduleLabels } from "@/features/task-templates/hooks/use-schedule-labels";
import {
  DUE_OPTIONS,
  OPENS_OPTIONS,
  isStartOfDay,
} from "@/features/task-templates/lib/completion-window";
import {
  opensAt,
  overdueAt,
  smallestGap,
  windowsOverlap,
} from "@/features/task-templates/lib/schedule";
import {
  draftWindow,
  type TaskDraft,
} from "@/features/task-templates/lib/task-draft";

type WindowFieldsProps = {
  idPrefix: string;
  draft: TaskDraft;
  times: string[];
  /** Issues are shown, so an empty choice says it is needed. */
  showErrors: boolean;
  onChange: (patch: Partial<TaskDraft>) => void;
};

/** Saved values outside the offered choices stay selectable instead of silently changing. */
function withCurrent<T>(options: readonly T[], current: T | null): T[] {
  return current === null || options.includes(current)
    ? [...options]
    : [...options, current];
}

/** The two choices of a completion window that is on; both start empty. */
export function WindowFields({
  idPrefix,
  draft,
  times,
  showErrors,
  onChange,
}: WindowFieldsProps) {
  const t = useTranslations("TasksPage.builder.window");
  const labels = useScheduleLabels();

  const label = (minutes: number | "never", forOpens: boolean) => {
    if (minutes === "never") return t("never");
    if (minutes === 0) return t("onTime");
    if (forOpens && isStartOfDay(minutes)) return t("startOfDay");
    const duration = labels.duration(minutes);
    return forOpens ? t("before", { duration }) : t("after", { duration });
  };

  const opensItems = withCurrent<number>(OPENS_OPTIONS, draft.opensBefore).map(
    (minutes) => ({ value: String(minutes), label: label(minutes, true) }),
  );
  const dueItems = withCurrent<number | "never">(
    DUE_OPTIONS,
    draft.dueAfter,
  ).map((minutes) => ({
    value: String(minutes),
    label: label(minutes, false),
  }));

  const window = draftWindow(draft);
  const first = times[0];
  const example =
    window && first
      ? window.dueAfter === null
        ? t("exampleNoDeadline", {
            time: first,
            opens: opensAt(first, window.opensBefore),
          })
        : t("example", {
            time: first,
            opens: opensAt(first, window.opensBefore),
            overdue: overdueAt(first, window.dueAfter),
          })
      : null;
  const gap = smallestGap(times);
  const overlap =
    window !== null &&
    window.dueAfter !== null &&
    gap !== null &&
    windowsOverlap(times, window.opensBefore, window.dueAfter);

  const select = (
    key: "opens" | "overdue",
    items: { value: string; label: string }[],
    value: string | null,
    apply: (value: string) => void,
  ) => {
    const missing = showErrors && value === null;
    const id = `${idPrefix}-${key}`;
    return (
      <Field data-invalid={missing}>
        <FieldLabel htmlFor={id}>{t(key)}</FieldLabel>
        <Select
          items={items}
          value={value}
          onValueChange={(next) => {
            if (next) apply(next);
          }}
        >
          <SelectTrigger id={id} aria-invalid={missing} className="w-full">
            <SelectValue placeholder={t("choose")} />
          </SelectTrigger>
          <SelectContent alignItemWithTrigger={false}>
            <SelectGroup>
              {items.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
        {missing ? (
          <FieldError errors={[{ message: t(`${key}Required`) }]} />
        ) : null}
      </Field>
    );
  };

  return (
    <div className="flex flex-col gap-3 border-t pt-3">
      <div className="grid grid-cols-2 gap-3">
        {select(
          "opens",
          opensItems,
          draft.opensBefore === null ? null : String(draft.opensBefore),
          (value) => onChange({ opensBefore: Number(value) }),
        )}
        {select(
          "overdue",
          dueItems,
          draft.dueAfter === null ? null : String(draft.dueAfter),
          (value) =>
            onChange({ dueAfter: value === "never" ? "never" : Number(value) }),
        )}
      </div>
      {example ? (
        <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
          <Clock3Icon className="size-4 shrink-0" aria-hidden />
          {example}
        </p>
      ) : null}
      {overlap && window?.dueAfter != null && gap !== null ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg bg-warning/15 px-3.5 py-3"
        >
          <TriangleAlertIcon
            className="mt-0.5 size-4 shrink-0 text-warning"
            aria-hidden
          />
          <span className="text-[13px]">
            <strong className="font-semibold">{t("overlapTitle")}</strong>{" "}
            {t("mobileOverlap", {
              gap: labels.duration(gap),
              length: labels.duration(window.opensBefore + window.dueAfter),
            })}
          </span>
        </div>
      ) : null}
    </div>
  );
}
