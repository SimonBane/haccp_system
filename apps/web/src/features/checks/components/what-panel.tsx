"use client";

import {
  FORM_APPLIES_TO,
  type FormAppliesTo,
  type MeasurementField,
  type TargetInput,
  type TargetResponse,
} from "@haccp/shared";
import { BuildingIcon, LayersIcon, PlusIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { FieldError } from "@/components/ui/field";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ResponsiveFormSheet } from "@/components/ui/responsive-form-sheet";
import { SelectedTargets } from "@/features/task-templates/components/builder/selected-targets";
import {
  TargetPicker,
  type CreateTargetResult,
} from "@/features/task-templates/components/builder/target-picker";
import type { CheckPlan, PlanIssues } from "../lib/check-plan";
import { ChoiceCards } from "./choice-cards";

type WhatPanelProps = {
  idPrefix: string;
  appliesTo: FormAppliesTo | "";
  plan: CheckPlan;
  /** Every item at the location, for the picker. */
  targets: TargetResponse[];
  fields: MeasurementField[];
  /** Null until issues are being shown. */
  issues: PlanIssues | null;
  locationName: string;
  layout: "desktop" | "mobile";
  onAppliesToChange: (value: FormAppliesTo) => void;
  onItemsChange: (targetIds: string[]) => void;
  onCreateTarget: (input: TargetInput) => Promise<CreateTargetResult>;
};

/** Edits what the check is filled in for: the whole location, or the items chosen at this location. */
export function WhatPanel({
  idPrefix,
  appliesTo,
  plan,
  targets,
  fields,
  issues,
  locationName,
  layout,
  onAppliesToChange,
  onItemsChange,
  onCreateTarget,
}: WhatPanelProps) {
  const t = useTranslations("ChecksPage.plan.what");
  const tTasks = useTranslations("TasksPage");
  const tb = useTranslations("TasksPage.builder");
  const [pickerOpen, setPickerOpen] = useState(false);
  const isMobile = layout === "mobile";

  const known = new Set(targets.map((target) => target.id));
  const selections = plan.draft.targets.filter(({ targetId }) =>
    known.has(targetId),
  );
  const selectedIds = selections.map(({ targetId }) => targetId);

  const picker = (
    <TargetPicker
      idPrefix={idPrefix}
      targets={targets}
      selectedIds={selectedIds}
      onToggle={(id) =>
        onItemsChange(
          selectedIds.includes(id)
            ? selectedIds.filter((value) => value !== id)
            : [...selectedIds, id],
        )
      }
      onSetMany={(ids, select) =>
        onItemsChange(
          select
            ? [...selectedIds, ...ids.filter((id) => !selectedIds.includes(id))]
            : selectedIds.filter((id) => !ids.includes(id)),
        )
      }
      onCreate={onCreateTarget}
      layout={isMobile ? "sheet" : "popover"}
    />
  );

  const showItems =
    appliesTo === FORM_APPLIES_TO.PER_ITEM && plan.when !== "on_demand";

  return (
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
        <ChoiceCards
          label={t("title")}
          value={appliesTo}
          invalid={issues?.what === "undecided"}
          options={[
            {
              value: FORM_APPLIES_TO.LOCATION,
              icon: BuildingIcon,
              title: t("options.location.title"),
              hint: t("options.location.hint"),
            },
            {
              value: FORM_APPLIES_TO.PER_ITEM,
              icon: LayersIcon,
              title: t("options.per_item.title"),
              hint: t("options.per_item.hint"),
            },
          ]}
          onChange={onAppliesToChange}
        />
        {issues?.what === "undecided" ? (
          <FieldError errors={[{ message: t("required") }]} />
        ) : null}
      </div>

      {appliesTo === FORM_APPLIES_TO.PER_ITEM && !showItems ? (
        <p className="text-sm text-muted-foreground">{t("onDemandNote")}</p>
      ) : null}

      {showItems ? (
        <div className="flex flex-col gap-3">
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-[13px] font-medium">
              {t("itemsLabel", { location: locationName })}
            </span>
            {selections.length > 0 ? (
              <span className="text-xs text-muted-foreground tabular-nums">
                {t("chosen", { count: selections.length })}
              </span>
            ) : null}
          </div>
          <SelectedTargets
            idPrefix={idPrefix}
            targets={targets}
            selections={selections}
            fields={fields}
            onRemove={(id) =>
              onItemsChange(selectedIds.filter((value) => value !== id))
            }
            layout="mobile"
          />
          {isMobile ? (
            <Button
              type="button"
              variant="outline"
              className="h-11 w-full"
              onClick={() => setPickerOpen(true)}
            >
              <PlusIcon data-icon="inline-start" />
              {tb("targets.add")}
            </Button>
          ) : (
            <Popover open={pickerOpen} onOpenChange={setPickerOpen}>
              <PopoverTrigger
                render={
                  <Button
                    type="button"
                    variant="outline"
                    className="self-start"
                  />
                }
              >
                <PlusIcon data-icon="inline-start" />
                {tb("targets.add")}
              </PopoverTrigger>
              <PopoverContent
                align="start"
                className="w-100 max-w-[calc(100vw-2rem)] gap-0 overflow-hidden p-0"
              >
                {picker}
              </PopoverContent>
            </Popover>
          )}
          {issues?.what === "items" ? (
            <FieldError errors={[{ message: tb("targets.required") }]} />
          ) : null}
        </div>
      ) : null}

      {isMobile ? (
        <ResponsiveFormSheet
          open={pickerOpen && showItems}
          onOpenChange={setPickerOpen}
          title={tb("targets.title")}
          closeLabel={tb("create.close")}
          footer={
            <Button
              type="button"
              className="h-11 w-full"
              onClick={() => setPickerOpen(false)}
            >
              {selections.length
                ? tb("targets.doneCount", {
                    items: tTasks("itemCount", { count: selections.length }),
                  })
                : tb("targets.done")}
            </Button>
          }
        >
          {picker}
        </ResponsiveFormSheet>
      ) : null}
    </div>
  );
}
