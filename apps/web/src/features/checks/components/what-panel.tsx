"use client";

import {
  CHECK_APPLIES_TO,
  type CheckAppliesTo,
  type MeasurementField,
  type TargetResponse,
} from "@haccp/shared";
import { LayersIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { Reveal } from "@/components/reveal";
import { FieldError } from "@/components/ui/field";
import type { CheckPlan, PlanIssues } from "../lib/check-plan";
import { ChoiceRow } from "./choice-row";
import { ItemChecklist } from "./item-checklist";

type WhatPanelProps = {
  appliesTo: CheckAppliesTo | "";
  plan: CheckPlan;
  /** Every item at the location, for the checklist. */
  targets: TargetResponse[];
  fields: MeasurementField[];
  /** Null until issues are being shown. */
  issues: PlanIssues | null;
  layout: "desktop" | "mobile";
  onAppliesToChange: (value: CheckAppliesTo) => void;
  onItemsChange: (targetIds: string[]) => void;
};

/** Edits what the check is filled in for: the whole location, or the items chosen at this location. */
export function WhatPanel({
  appliesTo,
  plan,
  targets,
  fields,
  issues,
  layout,
  onAppliesToChange,
  onItemsChange,
}: WhatPanelProps) {
  const t = useTranslations("ChecksPage.plan.what");
  const isMobile = layout === "mobile";

  const known = new Set(targets.map((target) => target.id));
  const selectedIds = plan.draft.targets
    .map(({ targetId }) => targetId)
    .filter((targetId) => known.has(targetId));

  const showItems =
    appliesTo === CHECK_APPLIES_TO.PER_ITEM && plan.when !== "on_demand";

  return (
    <div className="flex flex-col">
      <div className="flex flex-col gap-5">
        {/* The sheet's own title names the panel on a phone. */}
        {isMobile ? null : (
          <div className="flex items-center gap-3">
            <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
              <LayersIcon className="size-4" aria-hidden />
            </span>
            <div className="flex min-w-0 flex-col gap-0.5">
              <h2 className="font-medium">{t("title")}</h2>
              <span className="text-xs text-muted-foreground">
                {t("subtitle")}
              </span>
            </div>
          </div>
        )}

        <div className="flex flex-col gap-2">
          <ChoiceRow
            label={t("title")}
            value={appliesTo}
            invalid={issues?.what === "undecided"}
            compact={isMobile}
            options={[
              {
                value: CHECK_APPLIES_TO.LOCATION,
                title: t("options.location.title"),
              },
              {
                value: CHECK_APPLIES_TO.PER_ITEM,
                title: t("options.per_item.title"),
              },
            ]}
            onChange={onAppliesToChange}
          />
          {issues?.what === "undecided" ? (
            <FieldError errors={[{ message: t("required") }]} />
          ) : null}
        </div>

        {appliesTo === CHECK_APPLIES_TO.PER_ITEM && !showItems ? (
          <p className="text-sm text-muted-foreground">{t("onDemandNote")}</p>
        ) : null}
      </div>

      <Reveal open={showItems} className="flex flex-col gap-3 pt-5">
        <ItemChecklist
          targets={targets}
          selectedIds={selectedIds}
          fields={fields}
          invalid={issues?.what === "items"}
          layout={layout}
          onChange={onItemsChange}
        />
        {issues?.what === "items" ? (
          <FieldError errors={[{ message: t("items.required") }]} />
        ) : null}
      </Reveal>
    </div>
  );
}
