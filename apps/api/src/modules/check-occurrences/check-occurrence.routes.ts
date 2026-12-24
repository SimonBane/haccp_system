import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import { z } from "zod";
import {
  defineRouteHandler,
  errorResponse,
  jsonResponse,
} from "../../core/openapi/responses.js";
import { requireCronSecret } from "../../core/middleware/cron-secret.js";
import { getDb } from "../../lib/context.js";
import type { AppEnv } from "../../types.js";
import { checkOccurrenceService } from "./check-occurrence.service.js";

export const checkOccurrenceRoutes = new OpenAPIHono<AppEnv>();

checkOccurrenceRoutes.use("*", requireCronSecret);

const materializeResponseSchema = z.object({
  organizations: z.number(),
  processed: z.number(),
  created: z.number(),
  replaced: z.number(),
  deleted: z.number(),
});

const materializeRoute = createRoute({
  method: "get",
  path: "/materialize",
  tags: ["Internal"],
  security: [{ Bearer: [] }],
  responses: {
    200: jsonResponse(materializeResponseSchema),
    401: errorResponse("Unauthorized"),
  },
});

checkOccurrenceRoutes.openapi(
  materializeRoute,
  defineRouteHandler(materializeRoute, async (c) => {
    const summary = await checkOccurrenceService.reconcileAllOrganizations(
      getDb(c),
    );
    return c.json(summary, 200);
  }),
);
