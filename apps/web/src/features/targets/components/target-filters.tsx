"use client";

import { useTranslations } from "next-intl";
import { Separator } from "@/components/ui/separator";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { TargetFilter } from "@/features/targets/lib/target-tree";

const KIND_FILTERS = ["equipment", "area"] as const;

const CHIP_CLASS =
  "h-8 rounded-full px-3 text-muted-foreground hover:bg-muted/60 hover:text-foreground aria-pressed:bg-muted aria-pressed:text-foreground";

export function TargetFilters({
  value,
  onChange,
}: {
  value: TargetFilter;
  onChange: (filter: TargetFilter) => void;
}) {
  const t = useTranslations("TargetsPage.filters");

  return (
    <ToggleGroup
      aria-label={t("label")}
      value={[value]}
      // A single-select group still lets the pressed chip be toggled off; keep one filter on.
      onValueChange={(next) => {
        const filter = next.at(-1) as TargetFilter | undefined;
        if (filter) onChange(filter);
      }}
      spacing={1}
      className="flex-wrap"
    >
      <ToggleGroupItem value="all" className={CHIP_CLASS}>
        {t("all")}
      </ToggleGroupItem>
      <Separator
        orientation="vertical"
        className="mx-1 h-4 data-vertical:self-center"
      />
      {KIND_FILTERS.map((filter) => (
        <ToggleGroupItem key={filter} value={filter} className={CHIP_CLASS}>
          {t(filter)}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}
