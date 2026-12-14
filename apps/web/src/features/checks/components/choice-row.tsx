"use client";

import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "@/lib/utils";

type ChoiceRowProps<T extends string> = {
  label: string;
  /** "" selects none: a new check starts undecided. */
  value: T | "";
  options: { value: T; title: string }[];
  invalid?: boolean;
  /** Phone layout: taller touch targets. */
  compact: boolean;
  onChange: (value: T) => void;
};

/** A two-way choice on one row. */
export function ChoiceRow<T extends string>({
  label,
  value,
  options,
  invalid,
  compact,
  onChange,
}: ChoiceRowProps<T>) {
  return (
    <ToggleGroup
      aria-label={label}
      variant="outline"
      spacing={2}
      value={value ? [value] : []}
      onValueChange={(next) => {
        const picked = next[0] as T | undefined;
        if (picked) onChange(picked);
      }}
      className="grid w-full grid-cols-2"
    >
      {options.map(({ value: option, title }) => (
        <ToggleGroupItem
          key={option}
          value={option}
          aria-invalid={invalid || undefined}
          className={cn(
            "h-auto w-full py-1.5 whitespace-normal",
            compact ? "min-h-11" : "min-h-9",
            invalid && "border-destructive",
          )}
        >
          {title}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
