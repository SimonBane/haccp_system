"use client";

import { PlusIcon, XIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { useFocusAfterChange } from "@/hooks/use-focus-after-change";

type TimesPickerProps = {
  id: string;
  value: string[];
  max: number;
  invalid: boolean;
  onChange: (times: string[]) => void;
};

/** A time input per check time, then the add button, which moves along as times are added. */
export function TimesPicker({
  id,
  value,
  max,
  invalid,
  onChange,
}: TimesPickerProps) {
  const tw = useTranslations("ChecksPage.schedule.builder.when");
  const [focusIndex, setFocusIndex] = useState<number | null>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const focusAfterChange = useFocusAfterChange(value);
  const seen = new Set<string>();

  return (
    <div className="flex flex-wrap items-center gap-2">
      {value.map((time, index) => {
        const repeated = time !== "" && seen.has(time);
        seen.add(time);
        return (
          <InputGroup key={index} className="w-fit">
            <InputGroupInput
              id={index === 0 ? id : `${id}-${index}`}
              type="time"
              step={60}
              aria-label={tw("timeLabel", { number: index + 1 })}
              aria-invalid={repeated || (invalid && time === "") || undefined}
              autoFocus={index === focusIndex}
              value={time}
              onChange={(event) =>
                onChange(
                  value.map((other, at) =>
                    at === index ? event.target.value : other,
                  ),
                )
              }
              className="field-sizing-content tabular-nums [&::-webkit-calendar-picker-indicator]:hidden"
            />
            <InputGroupAddon align="inline-end">
              <InputGroupButton
                size="icon-xs"
                // Touch screens get a 44 px tap area around the small icon.
                className="relative pointer-coarse:after:absolute pointer-coarse:after:-inset-[11px]"
                aria-label={
                  time
                    ? tw("removeTime", { time })
                    : tw("removeBlankTime", { number: index + 1 })
                }
                onClick={() => {
                  setFocusIndex(null);
                  focusAfterChange(() => addRef.current);
                  onChange(value.filter((_, at) => at !== index));
                }}
              >
                <XIcon aria-hidden />
              </InputGroupButton>
            </InputGroupAddon>
          </InputGroup>
        );
      })}
      {value.length < max ? (
        <Button
          ref={addRef}
          type="button"
          variant="outline"
          className="h-(--control-h)"
          aria-invalid={(invalid && value.length === 0) || undefined}
          onClick={() => {
            setFocusIndex(value.length);
            onChange([...value, ""]);
          }}
        >
          <PlusIcon data-icon="inline-start" />
          {tw("addTime")}
        </Button>
      ) : null}
    </div>
  );
}
