import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  markAllNotificationsReadSchema,
  notificationListQuerySchema,
  notificationListResponseSchema,
  notificationResponseSchema,
  uuidParamSchema,
} from "@haccp/shared";
import {
  defineRouteHandler,
  errorResponse,
  jsonResponse,
} from "../../core/openapi/route-factory.js";
import { bearerSecurity } from "../../core/openapi/responses.js";
import { getCurrentMember, getDb } from "../../lib/context.js";
import type { AppEnv } from "../../types.js";
import { notificationService } from "./notification.service.js";

export const notificationRoutes = new OpenAPIHono<AppEnv>();

const listRoute = createRoute({
  method: "get",
  path: "/",
  tags: ["Notifications"],
  security: bearerSecurity,
  request: {
    query: notificationListQuerySchema,
  },
  responses: {
    200: jsonResponse(notificationListResponseSchema),
    400: errorResponse("Validation error"),
    401: errorResponse("Unauthorized"),
    403: errorResponse("Forbidden"),
  },
});

const getRoute = createRoute({
  method: "get",
  path: "/{id}",
  tags: ["Notifications"],
  security: bearerSecurity,
  request: {
    params: uuidParamSchema,
  },
  responses: {
    200: jsonResponse(notificationResponseSchema),
    400: errorResponse("Validation error"),
    401: errorResponse("Unauthorized"),
    403: errorResponse("Forbidden"),
    404: errorResponse("Not found"),
  },
});

const markReadRoute = createRoute({
  method: "post",
  path: "/{id}/read",
  tags: ["Notifications"],
  security: bearerSecurity,
  request: {
    params: uuidParamSchema,
  },
  responses: {
    204: { description: "Marked as read" },
    400: errorResponse("Validation error"),
    401: errorResponse("Unauthorized"),
    403: errorResponse("Forbidden"),
    404: errorResponse("Not found"),
  },
});

const markAllReadRoute = createRoute({
  method: "post",
  path: "/read-all",
  tags: ["Notifications"],
  security: bearerSecurity,
  request: {
    body: {
      // Without this a body that isn't JSON skips validation and arrives as {}.
      required: true,
      content: {
        "application/json": { schema: markAllNotificationsReadSchema },
      },
    },
  },
  responses: {
    204: { description: "Marked as read" },
    400: errorResponse("Validation error"),
    401: errorResponse("Unauthorized"),
    403: errorResponse("Forbidden"),
  },
});

notificationRoutes.openapi(
  listRoute,
  defineRouteHandler(listRoute, async (c) => {
    const { cursor } = c.req.valid("query");
    const result = await notificationService.list(
      getDb(c),
      getCurrentMember(c),
      cursor,
    );
    return c.json(result, 200);
  }),
);

notificationRoutes.openapi(
  getRoute,
  defineRouteHandler(getRoute, async (c) => {
    const { id } = c.req.valid("param");
    const result = await notificationService.get(
      getDb(c),
      getCurrentMember(c),
      id,
    );
    return c.json(result, 200);
  }),
);

notificationRoutes.openapi(markReadRoute, async (c) => {
  const { id } = c.req.valid("param");
  await notificationService.markRead(getDb(c), getCurrentMember(c), id);
  return c.body(null, 204);
});

notificationRoutes.openapi(markAllReadRoute, async (c) => {
  const { upTo } = c.req.valid("json");
  await notificationService.markAllRead(getDb(c), getCurrentMember(c), upTo);
  return c.body(null, 204);
});
