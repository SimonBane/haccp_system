import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  notificationSettingsResponseSchema,
  pauseNotificationsSchema,
  updateNotificationSettingsSchema,
} from "@haccp/shared";
import type { Context } from "hono";
import {
  errorResponse,
  jsonResponse,
} from "../../core/openapi/route-factory.js";
import { bearerSecurity, jsonBody } from "../../core/openapi/responses.js";
import {
  getCurrentOrganization,
  getDb,
  requireOrgContext,
} from "../../lib/context.js";
import type { AppEnv } from "../../types.js";
import { notificationSettingsService } from "./notification-settings.service.js";

export const notificationSettingsRoutes = new OpenAPIHono<AppEnv>();

function currentPerson(c: Context<AppEnv>) {
  const { userDbId, userId } = requireOrgContext(c);
  return { userId: userDbId, clerkUserId: userId };
}

const responses = {
  200: jsonResponse(notificationSettingsResponseSchema),
  401: errorResponse("Unauthorized"),
  403: errorResponse("Forbidden"),
};

const getRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["Notification settings"],
  security: bearerSecurity,
  responses,
});

const updateRoute = createRoute({
  method: "patch",
  path: "/",
  tags: ["Notification settings"],
  security: bearerSecurity,
  request: {
    body: jsonBody(updateNotificationSettingsSchema),
  },
  responses: { ...responses, 400: errorResponse("Validation error") },
});

const pauseRoute = createRoute({
  method: "post",
  path: "/pause",
  tags: ["Notification settings"],
  security: bearerSecurity,
  request: {
    body: jsonBody(pauseNotificationsSchema),
  },
  responses: { ...responses, 400: errorResponse("Validation error") },
});

const resumeRoute = createRoute({
  method: "delete",
  path: "/pause",
  tags: ["Notification settings"],
  security: bearerSecurity,
  responses,
});

notificationSettingsRoutes.openapi(getRoute, async (c) => {
  const result = await notificationSettingsService.get(
    getDb(c),
    currentPerson(c).userId,
  );
  return c.json(result, 200);
});

notificationSettingsRoutes.openapi(updateRoute, async (c) => {
  const input = c.req.valid("json");
  const result = await notificationSettingsService.update(
    getDb(c),
    currentPerson(c),
    input,
  );
  return c.json(result, 200);
});

notificationSettingsRoutes.openapi(pauseRoute, async (c) => {
  const input = c.req.valid("json");
  const result = await notificationSettingsService.pause(
    getDb(c),
    currentPerson(c),
    input,
    getCurrentOrganization(c).timezone,
  );
  return c.json(result, 200);
});

notificationSettingsRoutes.openapi(resumeRoute, async (c) => {
  const result = await notificationSettingsService.resume(
    getDb(c),
    currentPerson(c),
  );
  return c.json(result, 200);
});
