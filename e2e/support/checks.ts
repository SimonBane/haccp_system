import type {
  CheckListResponse,
  CheckResponse,
  CheckFieldsInput,
} from "@haccp/shared";
import type { APIRequestContext } from "@playwright/test";
import { json } from "./api.js";
import { E2E_PREFIX } from "./env.js";

// Schedules take their check's name: the seeded schedules keep a check each, so finding them by name
// stays unambiguous, and the schedules journeys create for themselves use the scratch checks.
export const FRIDGE_CHECK_NAME = `${E2E_PREFIX} Fridge reading`;
export const CLEANING_CHECK_NAME = `${E2E_PREFIX} Cleaning tick`;
export const ON_DEMAND_CHECK_NAME = `${E2E_PREFIX} Spill clean-up`;
export const SCRATCH_TICK_CHECK_NAME = `${E2E_PREFIX} Scratch tick`;
export const SCRATCH_READING_CHECK_NAME = `${E2E_PREFIX} Scratch reading`;

const FRIDGE_CHECK: CheckFieldsInput = {
  name: FRIDGE_CHECK_NAME,
  category: "temperature",
  appliesTo: "per_item",
  onDemand: false,
  definition: {
    correctiveAction: "required_on_fail",
    fields: [
      {
        id: "temperature",
        type: "measurement",
        label: "Temperature",
        required: true,
        parameter: "temperature",
        unit: "celsius",
        limits: { min: 0, max: 4 },
      },
    ],
  },
};

const CLEANING_CHECK: CheckFieldsInput = {
  name: CLEANING_CHECK_NAME,
  category: "cleaning",
  appliesTo: "location",
  onDemand: false,
  definition: {
    correctiveAction: "optional",
    fields: [
      { id: "cleaned", type: "checkbox", label: "Cleaned", required: true },
    ],
  },
};

const ON_DEMAND_CHECK: CheckFieldsInput = {
  ...CLEANING_CHECK,
  name: ON_DEMAND_CHECK_NAME,
  onDemand: true,
};

// Stored in the builder's shape, or its first save publishes a new version.
const BUILDER_CORRECTIVE = { answers: [], multiple: false, allowNote: true };

const SCRATCH_TICK_CHECK: CheckFieldsInput = {
  ...CLEANING_CHECK,
  name: SCRATCH_TICK_CHECK_NAME,
  definition: {
    ...CLEANING_CHECK.definition,
    correctiveAction: "required_on_fail",
    corrective: BUILDER_CORRECTIVE,
  },
};

const SCRATCH_READING_CHECK: CheckFieldsInput = {
  ...FRIDGE_CHECK,
  name: SCRATCH_READING_CHECK_NAME,
  definition: {
    ...FRIDGE_CHECK.definition,
    corrective: BUILDER_CORRECTIVE,
  },
};

/** The answers that complete the cleaning check, the way a tap on its row does. */
export const CLEANING_ANSWERS = { cleaned: true };

type Tenant = { locations: { id: string; isDefault: boolean }[] };

export const checksPath = (locationId: string) =>
  `/locations/${locationId}/checks`;

export async function defaultLocationId(
  api: APIRequestContext,
): Promise<string> {
  const tenant = await json<Tenant>(api, "get", "/tenant/current");
  const location =
    tenant.locations.find((entry) => entry.isDefault) ?? tenant.locations[0];
  return location.id;
}

/** A saved schedule as the save takes it back, so a save can keep it. */
function scheduleInputs(check: CheckResponse) {
  return check.schedules.map((schedule) => ({
    id: schedule.id,
    weekdays: schedule.weekdays,
    scheduledTimes: schedule.scheduledTimes,
    targets: schedule.targets.map(({ targetId }) => ({ targetId })),
    completionOpensBeforeMinutes: schedule.completionOpensBeforeMinutes,
    completionDueAfterMinutes: schedule.completionDueAfterMinutes,
  }));
}

/** Saves the check as it stands with `change` laid over it; the save is the only way to write one. */
export async function saveCheck(
  api: APIRequestContext,
  locationId: string,
  checkId: string,
  change: (current: CheckResponse) => Record<string, unknown>,
): Promise<CheckResponse> {
  const path = `${checksPath(locationId)}/${checkId}`;
  const current = await json<CheckResponse>(api, "get", path);
  return json<CheckResponse>(api, "put", path, {
    name: current.check.name,
    category: current.check.category,
    appliesTo: current.check.appliesTo,
    onDemand: current.check.onDemand,
    definition: current.check.latestVersion.definition,
    schedules: scheduleInputs(current),
    ...change(current),
    base: {
      updatedAt: current.check.updatedAt,
      schedules: current.schedules.map(({ id, updatedAt }) => ({
        id,
        updatedAt,
      })),
    },
  });
}

/** Adds one schedule to a check, keeping its others; returns the new schedule's id. */
export async function addSchedule(
  api: APIRequestContext,
  locationId: string,
  checkId: string,
  schedule: Record<string, unknown>,
): Promise<string> {
  let known = new Set<string>();
  const saved = await saveCheck(api, locationId, checkId, (current) => {
    known = new Set(current.schedules.map(({ id }) => id));
    return { schedules: [...scheduleInputs(current), schedule] };
  });
  const added = saved.schedules.find(({ id }) => !known.has(id));
  if (!added) throw new Error(`No schedule was added to check ${checkId}`);
  return added.id;
}

/** Leaves the check with exactly this schedule, changing the one it has rather than piling up. */
export async function setOnlySchedule(
  api: APIRequestContext,
  locationId: string,
  checkId: string,
  schedule: Record<string, unknown>,
): Promise<void> {
  await saveCheck(api, locationId, checkId, (current) => ({
    schedules: [
      {
        ...(current.schedules[0] ? { id: current.schedules[0].id } : {}),
        ...schedule,
      },
    ],
  }));
}

/** Stops every schedule of the named checks at a location. */
export async function clearSchedules(
  api: APIRequestContext,
  locationId: string,
  names: ReadonlySet<string>,
): Promise<void> {
  const { items } = await json<CheckListResponse>(
    api,
    "get",
    checksPath(locationId),
  );
  for (const check of items) {
    if (names.has(check.check.name) && check.schedules.length > 0) {
      await saveCheck(api, locationId, check.check.id, () => ({
        schedules: [],
      }));
    }
  }
}

/**
 * Checks are archived, never deleted, so seeding finds each by name, resets its settings and
 * republishes the canonical definition; the API skips a version when nothing changed.
 */
async function upsertCheck(
  api: APIRequestContext,
  locationId: string,
  existing: CheckResponse[],
  check: CheckFieldsInput,
): Promise<string> {
  const found = existing.find((row) => row.check.name === check.name);
  if (!found) {
    const created = await json<CheckResponse>(
      api,
      "post",
      checksPath(locationId),
      { ...check, schedules: [] },
    );
    return created.check.id;
  }

  await saveCheck(api, locationId, found.check.id, () => ({
    name: check.name,
    category: check.category,
    appliesTo: check.appliesTo,
    onDemand: check.onDemand,
    definition: check.definition,
    ...(check.onDemand ? { schedules: [] } : {}),
  }));
  return found.check.id;
}

export async function ensureE2eChecks(api: APIRequestContext): Promise<{
  fridgeReading: string;
  cleaning: string;
  onDemand: string;
  scratchTick: string;
  scratchReading: string;
}> {
  const locationId = await defaultLocationId(api);
  const { items } = await json<CheckListResponse>(
    api,
    "get",
    checksPath(locationId),
  );

  return {
    fridgeReading: await upsertCheck(api, locationId, items, FRIDGE_CHECK),
    cleaning: await upsertCheck(api, locationId, items, CLEANING_CHECK),
    onDemand: await upsertCheck(api, locationId, items, ON_DEMAND_CHECK),
    scratchTick: await upsertCheck(api, locationId, items, SCRATCH_TICK_CHECK),
    scratchReading: await upsertCheck(
      api,
      locationId,
      items,
      SCRATCH_READING_CHECK,
    ),
  };
}
