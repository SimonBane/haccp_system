import "server-only";

import {
  checkListResponseSchema,
  checkResponseSchema,
  employeeListResponseSchema,
  recordsListResponseSchema,
  recordsReportResponseSchema,
  targetListResponseSchema,
  tenantContextResponseSchema,
  todayResponseSchema,
  currentInstant,
  instantToIso,
  type CheckResponse,
  type EmployeeResponse,
  type RecordsListResponse,
  type RecordsReportResponse,
  type TargetResponse,
  type TenantContextResponse,
  type TodayResponse,
} from "@haccp/shared";
import { auth } from "@clerk/nextjs/server";
import { cacheLife } from "next/cache";
import { cookies } from "next/headers";
import { cache } from "react";

import { LOCATION_COOKIE, resolveLocationId } from "@/lib/location-preference";
import type { Read } from "./page-loaded-at";
import { locationScopedPath } from "./paths";
import {
  API_BASE_URL,
  ApiRequestError,
  networkRequestError,
  parseApiJson,
  throwIfApiError,
} from "./api-utils";

async function fetchApi(path: string, init?: RequestInit): Promise<Response> {
  try {
    const { getToken } = await auth();
    const token = await getToken();
    const response = await fetch(`${API_BASE_URL}${path}`, {
      ...init,
      cache: "no-store",
      headers: {
        ...init?.headers,
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
    });

    return await throwIfApiError(response);
  } catch (error) {
    if (error instanceof ApiRequestError) {
      throw error;
    }

    throw networkRequestError(error);
  }
}

async function fetchJson<T>(
  path: string,
  schema: { parse: (data: unknown) => T },
  init?: RequestInit,
): Promise<T> {
  const response = await fetchApi(path, init);

  return parseApiJson(response, schema);
}

async function readJson<T>(
  path: string,
  schema: { parse: (data: unknown) => T },
): Promise<Read<T>> {
  // Next refuses the clock in a page it can still prerender, and this makes it personal.
  await auth();
  // Before the request, so a change made while it runs counts as newer.
  const readAt = instantToIso(currentInstant());

  return { data: await fetchJson(path, schema), readAt };
}

/** The bare list, as the browser caches it. */
async function readItems<T>(
  path: string,
  schema: { parse: (data: unknown) => { items: T[] } },
): Promise<Read<T[]>> {
  const { data, readAt } = await readJson(path, schema);

  return { data: data.items, readAt };
}

/** For reads marked "use cache: private", which only the person's own browser keeps. */
async function loadedAhead<T>(read: () => Promise<T>): Promise<T> {
  // The shortest that Next still loads ahead with a link.
  cacheLife({ stale: 300 });
  try {
    return await read();
  } catch (error) {
    // Kept, the error would still show once the API is back.
    cacheLife({ stale: 0 });
    throw error;
  }
}

/** For screens that edit what they read. */
export async function getTenantContextFresh(): Promise<
  Read<TenantContextResponse>
> {
  return readJson("/tenant/current", tenantContextResponseSchema);
}

/** Deduped per render: `cache: "no-store"` opts out of Next fetch memoization. */
export const getTenantContext = cache(
  async (): Promise<Read<TenantContextResponse>> => {
    "use cache: private";
    return loadedAhead(getTenantContextFresh);
  },
);

export async function resolveActiveLocationId(
  tenant: TenantContextResponse,
): Promise<string> {
  const cookieStore = await cookies();
  const cookieLocationId = cookieStore.get(LOCATION_COOKIE)?.value;

  return resolveLocationId(tenant.locations, cookieLocationId);
}

export async function listEmployees(): Promise<Read<EmployeeResponse[]>> {
  "use cache: private";
  return loadedAhead(() => readItems("/employees", employeeListResponseSchema));
}

/** For screens that edit what they read. */
export async function listTargetsFresh(
  locationId: string,
): Promise<Read<TargetResponse[]>> {
  return readItems(
    locationScopedPath(locationId, "targets"),
    targetListResponseSchema,
  );
}

export async function listTargets(
  locationId: string,
): Promise<Read<TargetResponse[]>> {
  "use cache: private";
  return loadedAhead(() => listTargetsFresh(locationId));
}

export async function listChecks(
  locationId: string,
): Promise<Read<CheckResponse[]>> {
  "use cache: private";
  return loadedAhead(() =>
    readItems(
      locationScopedPath(locationId, "checks"),
      checkListResponseSchema,
    ),
  );
}

/** Null for a check that is archived, missing or out of reach, so the page can 404. */
export async function getCheck(
  locationId: string,
  checkId: string,
): Promise<CheckResponse | null> {
  try {
    return await fetchJson(
      `${locationScopedPath(locationId, "checks")}/${encodeURIComponent(checkId)}`,
      checkResponseSchema,
    );
  } catch (error) {
    if (
      error instanceof ApiRequestError &&
      (error.status === 404 || error.status === 400)
    ) {
      return null;
    }
    throw error;
  }
}

/** `date` is required: this runs in UTC on Vercel, so a local-zone default would discard the SSR payload. */
export async function getToday(
  locationId: string,
  date: string,
): Promise<Read<TodayResponse>> {
  "use cache: private";
  return loadedAhead(() =>
    readJson(
      `${locationScopedPath(locationId, "today")}?date=${encodeURIComponent(date)}`,
      todayResponseSchema,
    ),
  );
}

/** `query` is built by the Records feature so SSR and the grid controller agree byte for byte. */
export async function getRecordsPage(
  locationId: string,
  query: string,
): Promise<Read<RecordsListResponse>> {
  "use cache: private";
  return loadedAhead(() =>
    readJson(
      `${locationScopedPath(locationId, "records")}?${query}`,
      recordsListResponseSchema,
    ),
  );
}

/** One request for the whole report: the API captures generatedAt and reads it in one snapshot. */
export async function getRecordsReport(
  locationId: string,
  query: string,
): Promise<RecordsReportResponse> {
  return fetchJson(
    `${locationScopedPath(locationId, "records")}/report?${query}`,
    recordsReportResponseSchema,
  );
}
