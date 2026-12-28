import type { FormDefinition } from "@haccp/shared";
import { entryView, savedRecord } from "./entry-draft";
import type { HeldAnswers } from "./held-answers";
import type { TodayGroup } from "./today-day";

/** The items where the person must choose between two records. */
export function clashingKeys(
  group: TodayGroup,
  definition: FormDefinition,
  separator: string,
  { drafts, saving }: Pick<HeldAnswers, "drafts" | "saving">,
): ReadonlySet<string> {
  const clashing = group.checks.filter(({ key, checkItem }) => {
    const form = { definition, limits: checkItem.resolvedLimits, separator };
    const current = savedRecord(checkItem);
    return entryView(form, drafts[key], current, saving.has(key)).clash;
  });
  return new Set(clashing.map((check) => check.key));
}

/** The first item without a record, or with a choice still open. */
export function firstOpen(
  group: TodayGroup,
  clashing: ReadonlySet<string>,
  except?: string,
): string | null {
  return (
    group.checks.find(
      ({ key, isDone }) => (!isDone || clashing.has(key)) && key !== except,
    )?.key ?? null
  );
}

/** Where "Save and next" goes. An item still being saved is marked as done, but may yet fail. */
export function afterSaving(
  group: TodayGroup,
  {
    saving,
    clashing,
  }: { saving: ReadonlySet<string>; clashing: ReadonlySet<string> },
  savedKey: string,
): {
  next: string | null;
  isComplete: boolean;
  /** What is still being saved, for a save that ends before React has drawn this one. */
  saving: ReadonlySet<string>;
} {
  const others = group.checks.filter((check) => check.key !== savedKey);
  return {
    next:
      others.find(
        ({ key, isDone }) => (!isDone || clashing.has(key)) && !saving.has(key),
      )?.key ?? null,
    isComplete: others.every(
      ({ key, isDone }) => isDone && !saving.has(key) && !clashing.has(key),
    ),
    saving: new Set([...saving].filter((key) => key !== savedKey)),
  };
}
