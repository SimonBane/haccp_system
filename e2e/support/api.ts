import {
  expect,
  request as playwrightRequest,
  type APIRequestContext,
  type Page,
} from "@playwright/test";
import { API_BASE_URL } from "./env.js";

type ClerkGlobal = {
  Clerk?: { session?: { getToken: () => Promise<string | null> } };
};

/** The session's real Clerk token, so seeding goes through the same auth as the app. */
async function sessionToken(page: Page): Promise<string> {
  // Clerk hydrates after the page load event, so reading straight after goto() is a race.
  await page.waitForFunction(() => {
    const { Clerk } = globalThis as unknown as ClerkGlobal;
    return Boolean(Clerk?.session);
  });

  const token = await page.evaluate(async () => {
    const { Clerk } = globalThis as unknown as ClerkGlobal;
    return (await Clerk?.session?.getToken()) ?? null;
  });

  expect(token, "no Clerk session token on the page").toBeTruthy();
  return token!;
}

export async function apiContext(page: Page): Promise<APIRequestContext> {
  const token = await sessionToken(page);

  return playwrightRequest.newContext({
    baseURL: API_BASE_URL,
    extraHTTPHeaders: {
      Authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
  });
}

export async function json<T>(
  api: APIRequestContext,
  method: "get" | "post" | "put" | "patch" | "delete",
  path: string,
  body?: unknown,
): Promise<T> {
  const response = await api[method](path, body ? { data: body } : undefined);

  if (!response.ok()) {
    throw new Error(
      `${method.toUpperCase()} ${path} → ${response.status()}: ${await response.text()}`,
    );
  }

  // Deletes answer 204 with no body.
  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

/** Runs against the API as the person signed in on the page. */
export async function withApi<T>(
  page: Page,
  run: (api: APIRequestContext) => Promise<T>,
): Promise<T> {
  const api = await apiContext(page);
  try {
    return await run(api);
  } finally {
    await api.dispose();
  }
}
