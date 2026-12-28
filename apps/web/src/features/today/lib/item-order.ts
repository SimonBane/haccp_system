import type { TodayGroup } from "./today-day";

export function firstOpen(group: TodayGroup, except?: string): string | null {
  return (
    group.checks.find((check) => !check.isDone && check.key !== except)?.key ??
    null
  );
}

/** Where "Save and next" goes. An item still being saved is marked as done, but may yet fail. */
export function afterSaving(
  group: TodayGroup,
  saving: ReadonlySet<string>,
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
      others.find((check) => !check.isDone && !saving.has(check.key))?.key ??
      null,
    isComplete: others.every((check) => check.isDone && !saving.has(check.key)),
    saving: new Set([...saving].filter((key) => key !== savedKey)),
  };
}
