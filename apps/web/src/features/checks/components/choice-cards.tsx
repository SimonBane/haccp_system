"use client";

import type { LucideIcon } from "lucide-react";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";

type ChoiceCardsProps<T extends string> = {
  label: string;
  /** "" selects none: a new check starts undecided. */
  value: T | "";
  options: { value: T; icon: LucideIcon; title: string; hint: string }[];
  invalid?: boolean;
  onChange: (value: T) => void;
};

/** A two-way choice shown as cards, each with an icon tile, a title and a hint. */
export function ChoiceCards<T extends string>({
  label,
  value,
  options,
  invalid,
  onChange,
}: ChoiceCardsProps<T>) {
  return (
    <ToggleGroup
      aria-label={label}
      value={value ? [value] : []}
      onValueChange={(next) => {
        const picked = next[0] as T | undefined;
        if (picked) onChange(picked);
      }}
      className="grid w-full gap-2"
    >
      {options.map(({ value: option, icon: Icon, title, hint }) => (
        <ToggleGroupItem
          key={option}
          value={option}
          aria-invalid={invalid || undefined}
          className={cn(
            "group/card h-auto w-full items-start justify-start gap-3 rounded-xl border border-input p-3.5 text-left font-normal whitespace-normal",
            "aria-pressed:border-primary aria-pressed:bg-primary/[0.04] aria-pressed:ring-1 aria-pressed:ring-primary",
            invalid && "border-destructive",
          )}
        >
          <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted group-aria-pressed/card:bg-primary group-aria-pressed/card:text-primary-foreground">
            <Icon aria-hidden />
          </span>
          <span className="flex flex-col gap-0.5">
            <span className="font-medium">{title}</span>
            <span className="text-xs text-muted-foreground">{hint}</span>
          </span>
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
