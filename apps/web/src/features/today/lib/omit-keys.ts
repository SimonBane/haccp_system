export function omitKeys<T>(
  record: Record<string, T>,
  keys: readonly string[],
): Record<string, T> {
  return Object.fromEntries(
    Object.entries(record).filter(([key]) => !keys.includes(key)),
  );
}
