"use client";

import type { FieldType } from "@haccp/shared";
import { CircleAlertIcon, PlusIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { useId, useMemo, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { FIELD_TYPE_ICONS } from "../../lib/category-icon";
import type { FailRule } from "../../lib/check-builder";
import { formatMeasurementNumber } from "../../lib/measurement";

// Measurement leads: it is what most HACCP checks record.
const FIELD_TYPE_ORDER = [
  "measurement",
  "checkbox",
  "choice",
  "text",
  "date",
] as const satisfies readonly FieldType[];

type TypePickerProps = {
  canAdd: boolean;
  onAdd: (type: FieldType) => void;
};

const TYPE_ROW_CLASS =
  "h-auto w-full justify-start px-2 py-2 text-left font-normal [&>span]:w-full [&>span]:gap-3";

function TypeRowContent({
  type,
  trailing,
}: {
  type: FieldType;
  trailing: ReactNode;
}) {
  const t = useTranslations("ChecksPage.builder");
  const tChecks = useTranslations("Checks");
  const Icon = FIELD_TYPE_ICONS[type];
  return (
    <>
      <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-muted">
        <Icon aria-hidden />
      </span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="font-medium">{tChecks(`fieldTypes.${type}`)}</span>
        <span className="text-xs whitespace-normal text-muted-foreground">
          {t(`fieldTypeHints.${type}`)}
        </span>
      </span>
      {trailing}
    </>
  );
}

/** One button per field type, each with its hint, so picking a type needs no prior knowledge. */
export function FieldTypeList({ canAdd, onAdd }: TypePickerProps) {
  return (
    <ul className="flex flex-col gap-1">
      {FIELD_TYPE_ORDER.map((type) => (
        <li key={type}>
          <Button
            type="button"
            variant="ghost"
            disabled={!canAdd}
            className={TYPE_ROW_CLASS}
            onClick={() => onAdd(type)}
          >
            <TypeRowContent
              type={type}
              trailing={
                <PlusIcon className="text-muted-foreground" aria-hidden />
              }
            />
          </Button>
        </li>
      ))}
    </ul>
  );
}

/** The one way to add a field on desktop: a menu of types that always appends at the end. */
export function AddFieldMenu({
  canAdd,
  count,
  onAdd,
}: TypePickerProps & { count: number }) {
  const t = useTranslations("ChecksPage.builder");
  const empty = count === 0;
  return (
    <div
      className={cn(
        "flex flex-col items-center gap-3",
        empty &&
          "rounded-xl border border-dashed border-foreground/25 bg-background/60 px-4 py-8",
      )}
    >
      {empty ? (
        <p className="text-sm text-muted-foreground">{t("emptyCanvas")}</p>
      ) : null}
      <DropdownMenu>
        <DropdownMenuTrigger
          disabled={!canAdd}
          render={
            <Button
              type="button"
              variant="outline"
              className={cn(!empty && "w-full border-dashed bg-background/60")}
            />
          }
        >
          <PlusIcon data-icon="inline-start" />
          {t("addField")}
        </DropdownMenuTrigger>
        <DropdownMenuContent align="center" className="w-80 p-1.5">
          {FIELD_TYPE_ORDER.map((type) => (
            <DropdownMenuItem
              key={type}
              className="items-start gap-3 px-2 py-2"
              onClick={() => onAdd(type)}
            >
              <TypeRowContent type={type} trailing={null} />
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

export function FailRulesSummary({ rules }: { rules: FailRule[] }) {
  const t = useTranslations("ChecksPage.builder");
  const tChecks = useTranslations("Checks");
  const locale = useLocale();
  const headingId = useId();
  const orList = useMemo(
    () => new Intl.ListFormat(locale, { type: "disjunction" }),
    [locale],
  );

  function limitsRuleText(rule: Extract<FailRule, { kind: "limits" }>) {
    const value = (n: number) =>
      `${formatMeasurementNumber(n, rule.unit, locale)} ${tChecks(`units.${rule.unit}.symbol`)}`;
    const { min, max } = rule.limits;
    if (min !== null && max !== null) {
      return t("failRuleRange", {
        field: rule.label,
        min: value(min),
        max: value(max),
      });
    }
    if (min !== null)
      return t("failRuleBelow", { field: rule.label, min: value(min) });
    return t("failRuleAbove", { field: rule.label, max: value(max ?? 0) });
  }

  return (
    <section className="flex flex-col gap-2.5" aria-labelledby={headingId}>
      <h3 id={headingId} className="text-sm font-medium">
        {t("failsWhenTitle")}
      </h3>
      {rules.length > 0 ? (
        <ul className="flex flex-col gap-2 text-sm">
          {rules.map((rule) => (
            <li key={rule.fieldId} className="flex items-start gap-2">
              <CircleAlertIcon
                className="mt-0.5 size-3.5 shrink-0 text-destructive"
                aria-hidden
              />
              <span>
                {rule.kind === "options"
                  ? t("failRuleOptions", {
                      field: rule.label,
                      options: orList.format(rule.options),
                    })
                  : limitsRuleText(rule)}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{t("failsWhenEmpty")}</p>
      )}
    </section>
  );
}
