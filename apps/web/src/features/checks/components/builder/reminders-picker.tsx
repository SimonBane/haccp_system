"use client";

import { CHECK_MAX_REMINDERS } from "@haccp/shared";
import { PlusIcon, XIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupText,
} from "@/components/ui/input-group";
import { useScheduleLabels } from "@/features/checks/hooks/use-schedule-labels";
import {
  addReminder,
  formatReminderOffset,
  unusedReminderOffsets,
} from "@/features/checks/lib/reminder-options";

type RemindersPickerProps = {
  value: number[];
  onChange: (offsets: number[]) => void;
};

/** Picking an option adds it, so a reminder is never half filled in. */
export function RemindersPicker({ value, onChange }: RemindersPickerProps) {
  const t = useTranslations("ChecksPage.schedule.builder.reminders");
  const { duration } = useScheduleLabels();
  const label = (offset: number) =>
    formatReminderOffset(offset, {
      duration,
      before: (time) => t("before", { duration: time }),
      after: (time) => t("after", { duration: time }),
      atTime: t("atTime"),
    });

  return (
    <div className="flex flex-wrap items-center gap-2">
      {value.map((offset) => (
        <InputGroup key={offset} className="w-fit">
          <InputGroupText className="pr-1.5 pl-2.5 text-base whitespace-nowrap text-foreground tabular-nums md:text-sm">
            {label(offset)}
          </InputGroupText>
          <InputGroupAddon align="inline-end">
            <InputGroupButton
              size="icon-xs"
              // Phones get a 44 px tap area around the small icon.
              className="relative max-md:after:absolute max-md:after:-inset-2.5"
              aria-label={t("remove", { reminder: label(offset) })}
              onClick={() =>
                onChange(value.filter((other) => other !== offset))
              }
            >
              <XIcon aria-hidden />
            </InputGroupButton>
          </InputGroupAddon>
        </InputGroup>
      ))}
      {value.length < CHECK_MAX_REMINDERS ? (
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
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
            {unusedReminderOffsets(value).map((offset) => (
              <DropdownMenuItem
                key={offset}
                onClick={() => onChange(addReminder(value, offset))}
              >
                {label(offset)}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </div>
  );
}
