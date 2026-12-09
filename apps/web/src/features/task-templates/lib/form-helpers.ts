export type TargetSelection = { targetId: string };

export function applyTargetSelection(
  targetIds: readonly string[],
): TargetSelection[] {
  return targetIds.map((targetId) => ({ targetId }));
}
