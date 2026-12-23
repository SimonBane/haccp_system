"use client";

import { CHECK_MAX_REMINDERS } from "@haccp/shared";
import { PlusIcon, XIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { Fragment, useRef } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useScheduleLabels } from "@/features/checks/hooks/use-schedule-labels";
import {
  addReminder,
  formatReminderOffset,
  unusedReminderGroups,
} from "@/features/checks/lib/reminder-options";
import { useFocusAfterChange } from "@/hooks/use-focus-after-change";

type RemindersPickerProps = {
  labelledBy: string;
  value: number[];
  onChange: (offsets: number[]) => void;
};

/** Picking an option adds it, so a reminder is never half filled in. */
export function RemindersPicker({
  labelledBy,
  value,
  onChange,
}: RemindersPickerProps) {
  const t = useTranslations("ChecksPage.schedule.builder.reminders");
  const { duration } = useScheduleLabels();
  const addRef = useRef<HTMLButtonElement>(null);
  const removeRefs = useRef(new Map<number, HTMLButtonElement>());
  const focusAfterChange = useFocusAfterChange(value);
  const label = (offset: number) =>
    formatReminderOffset(offset, {
      duration,
      before: (time) => t("before", { duration: time }),
      after: (time) => t("after", { duration: time }),
      atTime: t("atTime"),
    });

  const add = (offset: number) => {
    const next = addReminder(value, offset);
    // The last one takes the add button with it, so the menu has nowhere to return focus.
    if (next.length >= CHECK_MAX_REMINDERS) {
      focusAfterChange(() => removeRefs.current.get(offset));
    }
    onChange(next);
  };

  return (
    <div
      role="group"
      aria-labelledby={labelledBy}
      className="flex flex-wrap items-center gap-2"
    >
      {value.map((offset) => (
        // Flat, unlike the time inputs above: a reminder is removed, never edited.
        <span
          key={offset}
          className="flex h-(--control-h) items-center gap-1 rounded-md bg-secondary pr-1.5 pl-2.5 text-base whitespace-nowrap text-secondary-foreground tabular-nums md:text-sm"
        >
          {label(offset)}
          <Button
            ref={(node) => {
              if (!node) return;
              removeRefs.current.set(offset, node);
              return () => {
                removeRefs.current.delete(offset);
              };
            }}
            type="button"
            variant="ghost"
            size="icon-xs"
            // Touch screens get a 44 px tap area around the small icon.
            className="relative text-muted-foreground hover:bg-foreground/10 pointer-coarse:after:absolute pointer-coarse:after:-inset-[11px]"
            aria-label={t("remove", { reminder: label(offset) })}
            onClick={() => {
              focusAfterChange(() => addRef.current);
              onChange(value.filter((other) => other !== offset));
            }}
          >
            <XIcon className="size-4" aria-hidden />
          </Button>
        </span>
      ))}
      {value.length < CHECK_MAX_REMINDERS ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                ref={addRef}
                type="button"
                variant="outline"
                className="h-(--control-h)"
              />
            }
          >
            <PlusIcon data-icon="inline-start" />
            {t("add")}
          </DropdownMenuTrigger>
          <DropdownMenuContent className="min-w-44">
            {unusedReminderGroups(value).map((offsets, index) => (
              <Fragment key={offsets[0]}>
                {index > 0 ? <DropdownMenuSeparator /> : null}
                {offsets.map((offset) => (
                  <DropdownMenuItem key={offset} onClick={() => add(offset)}>
                    {label(offset)}
                  </DropdownMenuItem>
                ))}
              </Fragment>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </div>
  );
}
