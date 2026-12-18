import {
  checkBaseOf,
  checkListResponseSchema,
  checkResponseSchema,
  type checkScheduleInputSchema,
  type CheckListResponse,
  type CheckResponse,
  type createCheckSchema,
  type CheckScheduleResponse,
  type updateCheckSchema,
} from "@haccp/shared";
import { randomUUID } from "node:crypto";
import type { z } from "zod";
import { FRIDGE_CHECK_DEFINITION } from "./fixtures.js";
import { apiRequest, type Actor } from "./request.js";

/** Request shapes as a caller sends them, defaults left out. */
export type ScheduleDraft = z.input<typeof checkScheduleInputSchema>;
export type CheckDraft = Partial<z.input<typeof createCheckSchema>>;
export type CheckChange = Partial<
  Omit<z.input<typeof updateCheckSchema>, "base">
>;

const checksPath = (locationId: string) => `/locations/${locationId}/checks`;

/** Names are unique per call so a spec never trips over another's check. */
function checkInput(draft: CheckDraft): z.input<typeof createCheckSchema> {
  return {
    name: `Check ${randomUUID()}`,
    category: "temperature",
    appliesTo: "per_item",
    onDemand: false,
    definition: FRIDGE_CHECK_DEFINITION,
    schedules: [],
    ...draft,
  };
}

export function postCheck(
  actor: Actor,
  locationId: string,
  draft: CheckDraft = {},
): Promise<Response> {
  return apiRequest(checksPath(locationId), {
    method: "POST",
    actor,
    body: JSON.stringify(checkInput(draft)),
  });
}

export async function createCheck(
  actor: Actor,
  locationId: string,
  draft: CheckDraft = {},
): Promise<CheckResponse> {
  const response = await postCheck(actor, locationId, draft);
  if (response.status !== 201) {
    throw new Error(`createCheck: ${response.status} ${await response.text()}`);
  }
  return checkResponseSchema.parse(await response.json());
}

export async function getCheck(
  actor: Actor,
  locationId: string,
  checkId: string,
): Promise<CheckResponse> {
  const response = await apiRequest(`${checksPath(locationId)}/${checkId}`, {
    actor,
  });
  if (response.status !== 200) {
    throw new Error(`getCheck: ${response.status} ${await response.text()}`);
  }
  return checkResponseSchema.parse(await response.json());
}

export async function listChecks(
  actor: Actor,
  locationId: string,
): Promise<CheckListResponse> {
  const response = await apiRequest(checksPath(locationId), { actor });
  if (response.status !== 200) {
    throw new Error(`listChecks: ${response.status} ${await response.text()}`);
  }
  return checkListResponseSchema.parse(await response.json());
}

/** A saved schedule as the save takes it back, so a spec can keep it while changing others. */
export function scheduleInputs(check: CheckResponse): ScheduleDraft[] {
  return check.schedules.map((schedule) => ({
    id: schedule.id,
    weekdays: schedule.weekdays,
    scheduledTimes: schedule.scheduledTimes,
    targets: schedule.targets.map(({ targetId }) => ({ targetId })),
    completionOpensBeforeMinutes: schedule.completionOpensBeforeMinutes,
    completionDueAfterMinutes: schedule.completionDueAfterMinutes,
  }));
}

/** Saves the check as it stands with `change` laid over it; `schedules` replaces the whole list. */
export async function saveCheck(
  actor: Actor,
  locationId: string,
  checkId: string,
  change: CheckChange = {},
): Promise<Response> {
  const current = await getCheck(actor, locationId, checkId);
  const body: z.input<typeof updateCheckSchema> = {
    name: current.check.name,
    category: current.check.category,
    appliesTo: current.check.appliesTo,
    onDemand: current.check.onDemand,
    definition: current.check.latestVersion.definition,
    schedules: scheduleInputs(current),
    ...change,
    base: checkBaseOf(current.check, current.schedules),
  };
  return apiRequest(`${checksPath(locationId)}/${checkId}`, {
    method: "PUT",
    actor,
    body: JSON.stringify(body),
  });
}

/** Adds one schedule, keeping the check's others; resolves to the schedule it made. */
export async function addSchedule(
  actor: Actor,
  locationId: string,
  checkId: string,
  schedule: Omit<ScheduleDraft, "id">,
): Promise<CheckScheduleResponse> {
  const current = await getCheck(actor, locationId, checkId);
  const known = new Set(current.schedules.map(({ id }) => id));
  const response = await saveCheck(actor, locationId, checkId, {
    schedules: [...scheduleInputs(current), schedule],
  });
  if (response.status !== 200) {
    throw new Error(`addSchedule: ${response.status} ${await response.text()}`);
  }
  const saved = checkResponseSchema.parse(await response.json());
  const added = saved.schedules.find(({ id }) => !known.has(id));
  if (!added) throw new Error("addSchedule: the save returned no new schedule");
  return added;
}

export function deleteCheck(
  actor: Actor,
  locationId: string,
  checkId: string,
): Promise<Response> {
  return apiRequest(`${checksPath(locationId)}/${checkId}`, {
    method: "DELETE",
    actor,
  });
}
