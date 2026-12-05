import { SEED_VARIANT, type SeedVariant } from "./catalog.js";

export const SEED_MAX_DAYS = 365;

const VARIANTS = new Set<string>(Object.values(SEED_VARIANT));

/** null when the value is not a whole number of days in range. */
export function parseSeedDays(value: string): number | null {
  const days = Number(value);
  return Number.isInteger(days) && days >= 1 && days <= SEED_MAX_DAYS
    ? days
    : null;
}

export function parseSeedVariant(value: string): SeedVariant | null {
  return VARIANTS.has(value) ? (value as SeedVariant) : null;
}
