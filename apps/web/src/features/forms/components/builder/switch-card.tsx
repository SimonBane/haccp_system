"use client";

import type { ReactNode } from "react";
import { Reveal } from "@/components/reveal";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldTitle,
} from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";

type Props = {
  id: string;
  label: string;
  description: string;
  checked: boolean;
  disabled?: boolean;
  onCheckedChange: (checked: boolean) => void;
  /** Settings that belong to the switch, revealed inside the card under it while it is on. */
  children?: ReactNode;
};

/** One setting per card: title, a short line on what it does, and its switch centred beside both. */
export function SwitchCard({
  id,
  label,
  description,
  checked,
  disabled,
  onCheckedChange,
  children,
}: Props) {
  return (
    <div
      className={cn(
        "flex flex-col rounded-lg border bg-card px-3.5 py-3",
        disabled && "opacity-60",
      )}
    >
      {/* A title, not a label: only the switch itself toggles. */}
      <Field
        orientation="horizontal"
        data-disabled={disabled}
        className="items-center justify-between gap-4"
      >
        <FieldContent className="gap-0.5">
          <FieldTitle id={`${id}-title`}>{label}</FieldTitle>
          <FieldDescription id={`${id}-description`} className="text-xs">
            {description}
          </FieldDescription>
        </FieldContent>
        <Switch
          id={id}
          className="self-center"
          aria-labelledby={`${id}-title`}
          aria-describedby={`${id}-description`}
          checked={checked}
          disabled={disabled}
          onCheckedChange={onCheckedChange}
        />
      </Field>
      {children === undefined ? null : (
        <Reveal open={checked} className="pt-3">
          {children}
        </Reveal>
      )}
    </div>
  );
}
