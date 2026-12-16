"use client";

import { TARGET_KIND, type TargetResponse } from "@haccp/shared";
import { useTranslations } from "next-intl";
import { UnitIcon } from "@/features/checks/components/unit-option";
import { useAnswerFormat } from "@/features/checks/hooks/use-answer-format";
import { storedRanges } from "@/features/targets/lib/item-limits";

/** The item's own allowed range, in the meta line under its name. */
export function ItemRange({ target }: { target: TargetResponse }) {
  const t = useTranslations("TargetsPage.range");
  const format = useAnswerFormat();
  if (target.kind === TARGET_KIND.COMPONENT) return null;

  const ranges = storedRanges(target.limits);
  const [first, ...rest] = ranges;
  if (!first) return null;

  const text = format.limits(first.range, first.unit) ?? "";
  const label = [
    t("chipLabel", { limits: text }),
    rest.length > 0 ? t("more", { count: rest.length }) : null,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <span
      className="flex shrink-0 items-center gap-1 tabular-nums"
      title={label}
    >
      <UnitIcon unit={first.unit} className="size-3 shrink-0" />
      <span aria-hidden>
        {text}
        {rest.length > 0 ? ` +${rest.length}` : null}
      </span>
      <span className="sr-only">{label}</span>
    </span>
  );
}
