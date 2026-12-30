"use client";

import {
  addCalendarDays,
  checkTargetLabel,
  zonedTimeString,
  type AnswersInput,
  type CorrectiveInput,
  type TodayOnDemandCheck,
  type TodayOnDemandItem,
  type TodayResponse,
  currentInstant,
} from "@haccp/shared";
import {
  CheckIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  ClipboardPlusIcon,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Fragment, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { ApiQueryError } from "@/components/api-query-error";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { pageWidthVariants } from "@/components/layout/page-container";
import {
  FALLBACK_CHECK_ICON,
  CHECK_CATEGORY_ICONS,
} from "@/features/checks/lib/category-icon";
import { useLocation } from "@/features/tenant/tenant-provider";
import { useOrgTimeZone } from "@/features/tenant/use-org-timezone";
import { useOrgToday } from "@/features/tenant/use-org-today";
import { useOnLeave, useOnShow } from "@/hooks/use-screen-visits";
import type { Read } from "@/lib/api/page-loaded-at";
import { cn } from "@/lib/utils";
import {
  CheckPanel,
  PANEL_COLUMN_CLASS,
  type PanelHeading,
} from "./components/check-panel";
import { HeldCheckForm } from "./components/held-check-form";
import { ItemChecks } from "./components/item-checks";
import { LogEntryPanel } from "./components/log-entry-panel";
import { InlineCheck } from "./components/inline-check";
import { TodayEmptyState } from "./components/today-empty-state";
import { TodayHeader } from "./components/today-header";
import { TodaySections } from "./components/today-sections";
import { useHeldDrafts } from "./hooks/use-held-drafts";
import { useSideBySide } from "./hooks/use-side-by-side";
import { useTodayLabels } from "./hooks/use-today-labels";
import { useTodayQuery } from "./hooks/use-today-query";
import { useTodaySaves } from "./hooks/use-today-saves";
import { formatLongDate } from "./lib/format";
import { correctiveFields } from "./lib/corrective-action";
import { tapFeedback } from "./lib/haptics";
import { hasDraftIn, type HeldAnswers } from "./lib/held-answers";
import { inlineField } from "./lib/inline-check";
import {
  pinnedSelection,
  selectionExists,
  type Selection,
} from "./lib/panel-selection";
import { asError } from "./lib/save-round";
import {
  buildTodayDay,
  checkShape,
  findGroup,
  type TodayEntry,
  type TodayGroup,
} from "./lib/today-day";

export function TodayView({
  initial,
  initialYesterday,
  initialLocationId,
}: {
  initial: Read<TodayResponse>;
  initialYesterday: Read<TodayResponse> | undefined;
  initialLocationId: string;
}) {
  const t = useTranslations("TodayPage");
  const locale = useLocale();
  const timeZone = useOrgTimeZone();
  // A sheet over the list until both fit side by side.
  const isMobile = !useSideBySide();
  const { locationId } = useLocation();

  // Ticks, so an overnight tablet does not keep yesterday's date.
  const { now, today: todayDate, readToday } = useOrgToday(initial.readAt);
  const [selectedDate, setSelectedDate] = useState(initial.data.date);
  useOnShow(() => setSelectedDate(readToday()));
  const [selection, setSelection] = useState<Selection | null>(null);
  const [lastSelection, setLastSelection] = useState<Selection | null>(null);
  // What a wide screen opened by itself.
  const [pinned, setPinned] = useState<Selection | null>(null);
  const [announcement, setAnnouncement] = useState("");

  // Latched so the sheet still has its content while it slides away.
  if (selection && selection !== lastSelection) setLastSelection(selection);

  const scope = `${locationId}|${selectedDate}`;
  const [resetFor, setResetFor] = useState(scope);

  const {
    data: response,
    error,
    refetch,
  } = useTodayQuery(selectedDate, {
    initial,
    initialLocationId,
  });

  const yesterdayDate = addCalendarDays(todayDate, -1);
  const { data: yesterday } = useTodayQuery(yesterdayDate, {
    initial: initialYesterday,
    initialLocationId,
    enabled: selectedDate === todayDate,
  });

  const currentUserId = response?.currentUserId ?? initial.data.currentUserId;
  const labels = useTodayLabels(currentUserId, timeZone);

  // A response for another day is only the placeholder while the right one loads.
  const day =
    response && response.date === selectedDate
      ? buildTodayDay(response, now, timeZone)
      : null;

  let yesterdayOpen = 0;
  if (yesterday && yesterday.date === yesterdayDate) {
    const built = buildTodayDay(yesterday, now, timeZone);
    yesterdayOpen = built.total - built.doneCount;
  }

  const { saving, failures, save, dismiss, createEntry } = useTodaySaves({
    date: selectedDate,
    currentUserId,
  });
  const runCreateEntry = createEntry.mutateAsync;
  const { drafts, typingIn, hold, forget, lostKeys, clearLost, settle, drop } =
    useHeldDrafts({ day, response, scope, saving });

  // Reset during render: another day or location must not open with this one's check.
  if (resetFor !== scope) {
    setResetFor(scope);
    setSelection(null);
    setLastSelection(null);
    setPinned(null);
  } else if (day && !isMobile && !selection) {
    const next = pinnedSelection(day, pinned);
    if (next !== pinned) setPinned(next);
    // Typed in, it counts as picked, so the person is told if it goes.
    else if (
      next &&
      next.type !== "log" &&
      hasDraftIn(drafts, { scope, groupKey: next.key })
    ) {
      setSelection(next);
    }
  }

  const answers: HeldAnswers = {
    drafts,
    typingIn,
    saving,
    failures,
    hold,
    reset: (keys) => {
      forget(keys);
      dismiss(keys);
    },
    settle,
    save: async (saves) => {
      tapFeedback();
      settle();
      return save(saves, forget);
    },
  };

  const announceRecorded = (title: string) => {
    setAnnouncement(t("a11y.recorded", { title }));
    toast.success(t("toasts.recorded", { title }));
  };

  const pick = (next: Selection) => {
    clearLost();
    setPinned(null);
    setSelection(next);
  };

  const closePanel = () => setSelection(null);

  // An unsaved answer must not pass for a record later, or be saved long after it was measured.
  const [visit, setVisit] = useState(0);
  useOnLeave(() => {
    if (selection?.type === "log") closePanel();
    drop();
    dismiss(Object.keys(failures));
    setVisit((current) => current + 1);
  });

  /** On a phone the check closes once it is done; beside the list it stays to show the result. */
  const finish = (key: string, title: string) => {
    announceRecorded(title);
    if (!isMobile) return;
    // Another check opened during the save stays open.
    setSelection((current) =>
      current && current.type !== "log" && current.key === key ? null : current,
    );
  };

  const handleCreateEntry = async (
    form: TodayOnDemandCheck,
    item: TodayOnDemandItem | null,
    values: AnswersInput,
    corrective?: CorrectiveInput,
  ): Promise<Error | null> => {
    tapFeedback();
    const opened = selection;
    const targetId = item?.targetId ?? null;
    try {
      await runCreateEntry({
        key: null,
        date: selectedDate,
        checkId: form.checkId,
        checkVersionId: form.checkVersionId,
        targetId,
        values,
        ...correctiveFields(corrective),
        // Filed under the day being viewed; the record itself keeps when it was really entered.
        entryDate: selectedDate,
        entryTime: zonedTimeString(currentInstant(), timeZone),
      });
      announceRecorded(form.name);
      setSelection((current) => (current === opened ? null : current));
      return null;
    } catch (createError) {
      return asError(createError);
    }
  };

  const onDemandChecks = response?.onDemand.checks ?? [];
  const isLoggable = day !== null && !day.isFuture;
  const canLog = isLoggable && onDemandChecks.length > 0;

  const shown = selection ?? (isMobile ? lastSelection : pinned);
  const changed =
    day &&
    shown &&
    shown.type !== "log" &&
    (lostKeys.includes(shown.key) || !selectionExists(day, shown))
      ? shown
      : null;

  let activeGroup: TodayGroup | null = null;
  let activeEntry: TodayEntry | null = null;
  if (day && shown?.type === "group") {
    activeGroup = findGroup(day, shown.key);
  } else if (day && shown?.type === "entry") {
    activeEntry = day.entries.find((entry) => entry.key === shown.key) ?? null;
  }
  // Even without forms: the panel says so when the last one is removed while it is open.
  const isLogging = shown?.type === "log" && isLoggable;

  let heading: PanelHeading | null = null;
  let body: ReactNode = null;

  if (changed) {
    heading = { title: changed.title, icon: CircleAlertIcon, tone: "muted" };
    body = (
      <Alert>
        <AlertDescription>{t("panel.changed")}</AlertDescription>
      </Alert>
    );
  } else if (activeGroup) {
    const group = activeGroup;
    const form = group.form;
    const CategoryIcon = form
      ? CHECK_CATEGORY_ICONS[form.category]
      : FALLBACK_CHECK_ICON;

    heading = {
      title: group.title,
      subtitle: group.isComplete
        ? t("panel.completed", {
            when: labels.completion(group.completedAt, group.completedBy),
          })
        : `${labels.when(group.window, group.scheduledTime)} · ${labels.progress(group)}`,
      icon: group.isComplete
        ? group.hasDeviation
          ? CircleAlertIcon
          : CheckIcon
        : CategoryIcon,
      tone: group.isComplete
        ? group.hasDeviation
          ? "destructive"
          : "success"
        : group.isLate
          ? "destructive"
          : "primary",
      badge: group.isComplete ? (
        <Badge variant="success">
          <CheckIcon />
          {t("panel.completedBadge")}
        </Badge>
      ) : group.isLate ? (
        <Badge variant="destructive">{t("row.late")}</Badge>
      ) : undefined,
    };

    if (!form) {
      body = (
        <Alert>
          <AlertDescription>{t("toasts.missingCheck")}</AlertDescription>
        </Alert>
      );
    } else {
      const shape = checkShape(group);
      const field = inlineField(form.definition);
      const [only] = group.checks;

      if (shape === "inline" && field) {
        body = (
          <InlineCheck
            key={group.key}
            group={group}
            form={form}
            field={field}
            answers={answers}
            currentUserId={currentUserId}
            todayDate={todayDate}
            onComplete={() => finish(group.key, group.title)}
          />
        );
      } else if (shape === "items") {
        body = (
          <ItemChecks
            key={group.key}
            group={group}
            form={form}
            answers={answers}
            currentUserId={currentUserId}
            todayDate={todayDate}
            onComplete={() => finish(group.key, group.title)}
          />
        );
      } else if (only) {
        body = (
          <HeldCheckForm
            groupKey={group.key}
            check={only}
            definition={form.definition}
            answers={answers}
            currentUserId={currentUserId}
            todayDate={todayDate}
            saveLabel={t("recordDialog.save")}
            disabled={only.status === "upcoming"}
            onSaved={() => finish(group.key, group.title)}
          />
        );
      }
    }
  } else if (activeEntry) {
    const entry = activeEntry;

    heading = {
      title: entry.checkItem.title,
      subtitle: [
        labels.completion(
          entry.checkItem.completedAt,
          entry.checkItem.completedBy,
        ),
        checkTargetLabel(entry.checkItem),
      ]
        .filter(Boolean)
        .join(" · "),
      icon: entry.isDeviation ? CircleAlertIcon : CheckIcon,
      tone: entry.isDeviation ? "destructive" : "success",
    };
    body = entry.form ? (
      <HeldCheckForm
        groupKey={entry.key}
        check={{
          key: entry.key,
          checkItem: entry.checkItem,
          status: "completed",
          isDone: true,
          isDeviation: entry.isDeviation,
        }}
        definition={entry.form.definition}
        answers={answers}
        currentUserId={currentUserId}
        todayDate={todayDate}
        saveLabel={t("recordDialog.save")}
        onSaved={() => finish(entry.key, entry.checkItem.title)}
      />
    ) : (
      <Alert>
        <AlertDescription>{t("toasts.missingCheck")}</AlertDescription>
      </Alert>
    );
  } else if (isLogging && response) {
    heading = {
      title: t("logEntry.title"),
      subtitle: formatLongDate(selectedDate, locale),
      icon: ClipboardPlusIcon,
      tone: "primary",
    };
    body = (
      <LogEntryPanel
        forms={onDemandChecks}
        items={response.onDemand.items}
        checkVersions={response.checkVersions}
        savedNote={
          day?.isToday
            ? t("logEntry.savedNow", { time: zonedTimeString(now, timeZone) })
            : t("logEntry.savedToDay", {
                date: formatLongDate(selectedDate, locale),
              })
        }
        isSaving={createEntry.isPending}
        onCreate={handleCreateEntry}
      />
    );
  }

  // Keyed, so a form's own steps and errors go with its answers.
  const form = <Fragment key={visit}>{body}</Fragment>;

  const header = (
    <TodayHeader
      date={selectedDate}
      todayDate={todayDate}
      now={now}
      timeZone={timeZone}
      progress={{
        total: day?.total ?? 0,
        done: day?.doneCount ?? 0,
        deviations: day?.deviationCount ?? 0,
      }}
      onDateChange={setSelectedDate}
      onLogEntry={canLog ? () => pick({ type: "log" }) : undefined}
    />
  );

  if (!day) {
    return (
      <div className="flex flex-1 flex-col">
        {header}
        {error && !response ? (
          <div className={cn(pageWidthVariants({ width: "wide" }), "pt-6")}>
            <ApiQueryError error={error} onRetry={() => void refetch()} />
          </div>
        ) : (
          <div className="flex justify-center py-24" aria-busy="true">
            <Spinner className="size-8" />
            <span className="sr-only">{t("loading")}</span>
          </div>
        )}
      </div>
    );
  }

  const isEmpty = day.total === 0 && day.entries.length === 0;
  const hasPanel = heading !== null;

  return (
    <div className="flex flex-1 flex-col">
      {header}

      <div
        className={cn(
          pageWidthVariants({ width: "wide" }),
          "flex flex-1 flex-col gap-6 pt-4 pb-16 md:pt-6 xl:flex-row xl:items-start",
        )}
      >
        <div className="flex min-w-0 flex-col gap-5 xl:flex-1">
          {day.isToday && yesterdayOpen > 0 ? (
            <Button
              variant="outline"
              className="h-auto min-h-11 w-full justify-start px-3.5 py-2 text-left font-normal whitespace-normal [&>span]:w-full [&>span]:justify-between"
              onClick={() => setSelectedDate(yesterdayDate)}
              data-testid="yesterday-hint"
            >
              {t("yesterdayHint", { count: yesterdayOpen })}
              <ChevronRightIcon className="shrink-0 text-muted-foreground" />
            </Button>
          ) : null}

          {isEmpty ? (
            <TodayEmptyState />
          ) : (
            <TodaySections
              day={day}
              selectedKey={
                !isMobile && shown && shown.type !== "log" ? shown.key : null
              }
              currentUserId={currentUserId}
              timeZone={timeZone}
              onOpenGroup={(group) =>
                pick({ type: "group", key: group.key, title: group.title })
              }
              onOpenEntry={(entry) =>
                pick({
                  type: "entry",
                  key: entry.key,
                  title: entry.checkItem.title,
                })
              }
            />
          )}

          {day.isFuture && !isEmpty ? (
            <p className="px-1 text-sm text-muted-foreground">
              {t("futureNote")}
            </p>
          ) : null}
        </div>

        {/* Always here: taking it away when a tablet is turned would close the check. */}
        <CheckPanel
          mode="sheet"
          open={isMobile && selection !== null && hasPanel}
          heading={heading}
          backLabel={t("panel.back")}
          onClose={closePanel}
        >
          {isMobile ? form : null}
        </CheckPanel>
        {isMobile || (isEmpty && !hasPanel) ? null : (
          <div className={cn("min-w-0 max-xl:hidden", PANEL_COLUMN_CLASS)}>
            <CheckPanel
              mode="card"
              open
              heading={heading}
              backLabel={t("panel.back")}
              onClose={closePanel}
            >
              {hasPanel ? (
                form
              ) : (
                <p className="py-10 text-center text-sm text-muted-foreground">
                  {day.isFuture ? t("futureNote") : t("panel.empty")}
                </p>
              )}
            </CheckPanel>
          </div>
        )}
      </div>

      <span aria-live="polite" className="sr-only">
        {announcement}
      </span>
    </div>
  );
}
