"use client";

import { zonedDateString, isAfter } from "@haccp/shared";
import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { DatePicker } from "@/components/date-picker";
import { SaveError } from "@/components/save-error";
import { Button } from "@/components/ui/button";
import { DialogFooter } from "@/components/ui/dialog";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { ResponsiveFormDialog } from "@/components/ui/responsive-form-dialog";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useOrgTimeZone } from "@/features/tenant/use-org-timezone";
import { useNow } from "@/hooks/use-now";
import { ApiRequestError } from "@/lib/api/api-utils";
import { formatNumericDate } from "@/lib/date";
import { useNotificationSettings } from "../hooks/use-notification-settings";
import { useNotificationSettingsMutations } from "../hooks/use-notification-settings-mutations";
import { clockLabel } from "../lib/clock-label";
import {
  customPauseRange,
  customPauseTimes,
  initialCustomPause,
  timeForDate,
} from "../lib/custom-pause";

type Choice = { date: string; time: string };

export function CustomPauseDialog({
  open,
  openedAt,
  onDismiss,
  onSaved,
}: {
  open: boolean;
  openedAt: Temporal.Instant;
  onDismiss: (open: boolean, details?: { reason: string }) => void;
  onSaved: () => void;
}) {
  const t = useTranslations("CustomPause");
  const timeZone = useOrgTimeZone();
  const { settings } = useNotificationSettings();
  // A new element each opening, so a failure of the last one is told elsewhere.
  const form = useRef<HTMLFormElement>(null);
  const { pause } = useNotificationSettingsMutations(form);
  const tick = useNow(open ? 10_000 : null);
  const [edited, setEdited] = useState<
    (Choice & { openedAt: Temporal.Instant }) | null
  >(null);
  const formId = useId();
  const dateId = useId();
  const dateLabelId = useId();
  const timeId = useId();

  // The last tick can be older than the opening.
  const at = { now: isAfter(tick, openedAt) ? tick : openedAt, timeZone };
  const { date, time } =
    edited?.openedAt === openedAt
      ? edited
      : initialCustomPause(settings?.workingHours ?? null, {
          now: openedAt,
          timeZone,
        });
  const times = customPauseTimes(date, at);
  const range = customPauseRange(at);
  const outOfRange = date < range.min || date > range.max;
  // Every refusal is a 400, and dates outside the range are never sent.
  const passed =
    pause.error instanceof ApiRequestError && pause.error.status === 400;

  const { reset } = pause;
  // A new opening starts without the last one's failure or answer.
  useEffect(() => reset(), [openedAt, reset]);

  function change(next: Choice) {
    if (pause.isError) reset();
    setEdited({ openedAt, ...next });
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (outOfRange || pause.isPending) return;
    pause.mutate({ until: "moment", date, time }, { onSuccess: onSaved });
  }

  return (
    <ResponsiveFormDialog
      open={open}
      // It only ever asks to close: nothing inside opens it.
      onOpenChange={onDismiss}
      title={t("title")}
      closeLabel={t("close")}
      // md, where the sheet becomes a dialog: the sheet must stay full width.
      className="md:max-w-sm"
      footer={
        <DialogFooter>
          <Button
            type="submit"
            form={formId}
            className="w-full"
            isLoading={pause.isPending}
          >
            {t("submit")}
          </Button>
        </DialogFooter>
      }
    >
      {/* noValidate: a date outside the range gets the message below, not the browser's. */}
      <form ref={form} id={formId} noValidate onSubmit={submit}>
        <FieldGroup className="gap-4">
          <Field data-invalid={outOfRange}>
            <FieldLabel id={dateLabelId} htmlFor={dateId}>
              {t("date")}
            </FieldLabel>
            <DatePicker
              id={dateId}
              labelId={dateLabelId}
              value={date}
              min={range.min}
              max={range.max}
              today={zonedDateString(at.now, timeZone)}
              invalid={outOfRange}
              placeholder={t("datePlaceholder")}
              onChange={(next) =>
                change({
                  date: next,
                  time: timeForDate(next, time, at),
                })
              }
            />
            {outOfRange ? (
              <FieldError>
                {t("dateOutOfRange", {
                  min: formatNumericDate(range.min),
                  max: formatNumericDate(range.max),
                })}
              </FieldError>
            ) : null}
          </Field>

          <Field data-invalid={passed}>
            <FieldLabel htmlFor={timeId}>{t("time")}</FieldLabel>
            <Select
              value={time}
              disabled={times.length === 0}
              onValueChange={(next, { reason }) => {
                // Base UI replaces a selected time that left the list; keep the person's choice.
                const replaced = reason === "none" && !times.includes(time);
                if (next !== null && !replaced) change({ date, time: next });
              }}
            >
              <SelectTrigger
                id={timeId}
                aria-invalid={passed}
                className="w-full tabular-nums"
              >
                <SelectValue>{clockLabel(time)}</SelectValue>
              </SelectTrigger>
              <SelectContent alignItemWithTrigger={false}>
                <SelectGroup>
                  {times.map((each) => (
                    <SelectItem key={each} value={each}>
                      {clockLabel(each)}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
            {passed ? <FieldError>{t("laterTime")}</FieldError> : null}
          </Field>
        </FieldGroup>
        {passed ? null : <SaveError error={pause.error} />}
      </form>
    </ResponsiveFormDialog>
  );
}
