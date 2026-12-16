import type {
  CheckListResponse,
  CheckResponse,
  CreateFormInput,
} from "@haccp/shared";
import type { APIRequestContext } from "@playwright/test";
import { json } from "./api.js";
import { E2E_PREFIX } from "./env.js";

// Tasks take their form's name: the seeded tasks keep a form each, so finding them by name stays
// unambiguous, and the tasks journeys create for themselves use the scratch forms.
export const FRIDGE_FORM_NAME = `${E2E_PREFIX} Fridge reading`;
export const CLEANING_FORM_NAME = `${E2E_PREFIX} Cleaning tick`;
export const ON_DEMAND_FORM_NAME = `${E2E_PREFIX} Spill clean-up`;
export const SCRATCH_TICK_FORM_NAME = `${E2E_PREFIX} Scratch tick`;
export const SCRATCH_READING_FORM_NAME = `${E2E_PREFIX} Scratch reading`;

const FRIDGE_FORM: CreateFormInput = {
  name: FRIDGE_FORM_NAME,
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

const CLEANING_FORM: CreateFormInput = {
  name: CLEANING_FORM_NAME,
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

const ON_DEMAND_FORM: CreateFormInput = {
  ...CLEANING_FORM,
  name: ON_DEMAND_FORM_NAME,
  onDemand: true,
};

// Stored in the builder's shape, or its first save publishes a new version.
const BUILDER_CORRECTIVE = { answers: [], multiple: false, allowNote: true };

const SCRATCH_TICK_FORM: CreateFormInput = {
  ...CLEANING_FORM,
  name: SCRATCH_TICK_FORM_NAME,
  definition: {
    ...CLEANING_FORM.definition,
    correctiveAction: "required_on_fail",
    corrective: BUILDER_CORRECTIVE,
  },
};

const SCRATCH_READING_FORM: CreateFormInput = {
  ...FRIDGE_FORM,
  name: SCRATCH_READING_FORM_NAME,
  definition: {
    ...FRIDGE_FORM.definition,
    corrective: BUILDER_CORRECTIVE,
  },
};

/** The answers that complete a task on the cleaning form, the way a tap on its row does. */
export const CLEANING_ANSWERS = { cleaned: true };

type Tenant = { locations: { id: string; isDefault: boolean }[] };

const checksPath = (locationId: string) => `/locations/${locationId}/checks`;

async function defaultLocationId(api: APIRequestContext): Promise<string> {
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
async function saveCheck(
  api: APIRequestContext,
  locationId: string,
  formId: string,
  change: (current: CheckResponse) => Record<string, unknown>,
): Promise<CheckResponse> {
  const path = `${checksPath(locationId)}/${formId}`;
  const current = await json<CheckResponse>(api, "get", path);
  return json<CheckResponse>(api, "put", path, {
    name: current.form.name,
    category: current.form.category,
    appliesTo: current.form.appliesTo,
    onDemand: current.form.onDemand,
    definition: current.form.latestVersion.definition,
    schedules: scheduleInputs(current),
    ...change(current),
    base: {
      updatedAt: current.form.updatedAt,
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
  formId: string,
  schedule: Record<string, unknown>,
): Promise<string> {
  let known = new Set<string>();
  const saved = await saveCheck(api, locationId, formId, (current) => {
    known = new Set(current.schedules.map(({ id }) => id));
    return { schedules: [...scheduleInputs(current), schedule] };
  });
  const added = saved.schedules.find(({ id }) => !known.has(id));
  if (!added) throw new Error(`No schedule was added to check ${formId}`);
  return added.id;
}

/** Leaves the check with exactly this schedule, changing the one it has rather than piling up. */
export async function setOnlySchedule(
  api: APIRequestContext,
  locationId: string,
  formId: string,
  schedule: Record<string, unknown>,
): Promise<void> {
  await saveCheck(api, locationId, formId, (current) => ({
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
    if (names.has(check.form.name) && check.schedules.length > 0) {
      await saveCheck(api, locationId, check.form.id, () => ({
        schedules: [],
      }));
    }
  }
}

/**
 * Checks are archived, never deleted, so seeding finds each by name, resets its settings and
 * republishes the canonical definition; the API skips a version when nothing changed.
 */
async function upsertForm(
  api: APIRequestContext,
  locationId: string,
  existing: CheckResponse[],
  form: CreateFormInput,
): Promise<string> {
  const found = existing.find((row) => row.form.name === form.name);
  if (!found) {
    const created = await json<CheckResponse>(
      api,
      "post",
      checksPath(locationId),
      { ...form, schedules: [] },
    );
    return created.form.id;
  }

  await saveCheck(api, locationId, found.form.id, () => ({
    name: form.name,
    category: form.category,
    appliesTo: form.appliesTo,
    onDemand: form.onDemand,
    definition: form.definition,
    ...(form.onDemand ? { schedules: [] } : {}),
  }));
  return found.form.id;
}

export async function ensureE2eForms(api: APIRequestContext): Promise<{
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
    fridgeReading: await upsertForm(api, locationId, items, FRIDGE_FORM),
    cleaning: await upsertForm(api, locationId, items, CLEANING_FORM),
    onDemand: await upsertForm(api, locationId, items, ON_DEMAND_FORM),
    scratchTick: await upsertForm(api, locationId, items, SCRATCH_TICK_FORM),
    scratchReading: await upsertForm(
      api,
      locationId,
      items,
      SCRATCH_READING_FORM,
    ),
  };
}
