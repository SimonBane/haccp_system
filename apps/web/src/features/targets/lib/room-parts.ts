import type { TargetResponse } from "@haccp/shared";

/** A part in the room sheet; `id` is null until it is saved. */
export type PartDraft = { id: string | null; name: string };

export const SUGGESTED_PARTS = ["walls", "floor", "ceiling", "door"] as const;

export function partDrafts(parts: readonly TargetResponse[]): PartDraft[] {
  return parts.map((item) => ({ id: item.id, name: item.name }));
}

/** Parts are added or removed, never renamed: a removed one leaves the checks that inspect it. */
export function planPartChanges(
  existing: readonly TargetResponse[],
  draft: readonly PartDraft[],
): { add: string[]; remove: TargetResponse[] } {
  const kept = new Set(draft.flatMap((item) => (item.id ? [item.id] : [])));
  return {
    add: draft.flatMap((item) => (item.id ? [] : [item.name])),
    remove: existing.filter((item) => !kept.has(item.id)),
  };
}

/** Mirrors the database: a part's name is unique within its room, case ignored. */
const sameName = (a: string, b: string) =>
  a.trim().toLocaleLowerCase() === b.trim().toLocaleLowerCase();

/** In a fixed order, so turning a part on or off never moves a chip. */
export function partChoices(
  saved: readonly TargetResponse[],
  suggestions: readonly string[],
  draft: readonly PartDraft[],
): string[] {
  const names: string[] = [];
  for (const name of [
    ...saved.map((item) => item.name),
    ...suggestions,
    ...draft.map((item) => item.name),
  ]) {
    if (!names.some((other) => sameName(other, name))) names.push(name);
  }
  return names;
}

export function togglePart(
  draft: readonly PartDraft[],
  saved: readonly TargetResponse[],
  name: string,
): PartDraft[] {
  if (draft.some((item) => sameName(item.name, name))) {
    return draft.filter((item) => !sameName(item.name, name));
  }
  const kept = saved.find((item) => sameName(item.name, name));
  return [
    ...draft,
    kept ? { id: kept.id, name: kept.name } : { id: null, name: name.trim() },
  ];
}

/** Typing a part the room already has keeps it chosen rather than turning it off. */
export function addPart(
  draft: readonly PartDraft[],
  saved: readonly TargetResponse[],
  name: string,
): readonly PartDraft[] {
  if (name.trim() === "" || draft.some((item) => sameName(item.name, name))) {
    return draft;
  }
  return togglePart(draft, saved, name);
}
