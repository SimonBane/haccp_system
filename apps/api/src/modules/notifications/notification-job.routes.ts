import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { z } from "zod";
import { requireCronSecret } from "../../core/middleware/cron-secret.js";
import {
  defineRouteHandler,
  errorResponse,
  jsonResponse,
} from "../../core/openapi/responses.js";
import { getDb } from "../../lib/context.js";
import type { AppEnv } from "../../types.js";
import { deliveryService } from "./delivery.service.js";
import { notificationService } from "./notification.service.js";

export const notificationJobRoutes = new OpenAPIHono<AppEnv>();

notificationJobRoutes.use("*", requireCronSecret);

const cleanupRoute = createRoute({
  method: "get",
  path: "/cleanup",
  tags: ["Internal"],
  security: [{ Bearer: [] }],
  responses: {
    200: jsonResponse(z.object({ deleted: z.number() })),
    401: errorResponse("Unauthorized"),
  },
});

notificationJobRoutes.openapi(
  cleanupRoute,
  defineRouteHandler(cleanupRoute, async (c) => {
    const result = await notificationService.deleteExpired(getDb(c));
    return c.json(result, 200);
  }),
);

const sendRoute = createRoute({
  method: "get",
  path: "/send",
  tags: ["Internal"],
  security: [{ Bearer: [] }],
  responses: {
    200: jsonResponse(
      z.object({
        sent: z.number(),
        failed: z.number(),
        retried: z.number(),
        postponed: z.number(),
      }),
    ),
    401: errorResponse("Unauthorized"),
  },
});

notificationJobRoutes.openapi(
  sendRoute,
  defineRouteHandler(sendRoute, async (c) => {
    const summary = await deliveryService.sendDue(getDb(c));
    return c.json(summary, 200);
  }),
);
