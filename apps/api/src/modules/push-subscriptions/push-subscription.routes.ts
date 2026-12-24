import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  pushSubscriptionInputSchema,
  pushSubscriptionRemoveSchema,
} from "@haccp/shared";
import { errorResponse } from "../../core/openapi/route-factory.js";
import { bearerSecurity } from "../../core/openapi/responses.js";
import { getDb, requireOrgContext } from "../../lib/context.js";
import type { AppEnv } from "../../types.js";
import { pushSubscriptionService } from "./push-subscription.service.js";

export const pushSubscriptionRoutes = new OpenAPIHono<AppEnv>();

const registerRoute = createRoute({
  method: "post",
  path: "/",
  tags: ["Push subscriptions"],
  security: bearerSecurity,
  request: {
    body: {
      // Without this a body that isn't JSON skips validation and arrives as {}.
      required: true,
      content: {
        "application/json": { schema: pushSubscriptionInputSchema },
      },
    },
  },
  responses: {
    204: { description: "Registered" },
    400: errorResponse("Validation error"),
    401: errorResponse("Unauthorized"),
    403: errorResponse("Forbidden"),
  },
});

const removeRoute = createRoute({
  method: "delete",
  path: "/",
  tags: ["Push subscriptions"],
  security: bearerSecurity,
  request: {
    body: {
      required: true,
      content: {
        "application/json": { schema: pushSubscriptionRemoveSchema },
      },
    },
  },
  responses: {
    204: { description: "Removed, or there was nothing of yours to remove" },
    400: errorResponse("Validation error"),
    401: errorResponse("Unauthorized"),
    403: errorResponse("Forbidden"),
  },
});

pushSubscriptionRoutes.openapi(registerRoute, async (c) => {
  const input = c.req.valid("json");
  await pushSubscriptionService.register(
    getDb(c),
    requireOrgContext(c).userDbId,
    input,
  );
  return c.body(null, 204);
});

pushSubscriptionRoutes.openapi(removeRoute, async (c) => {
  const { endpoint } = c.req.valid("json");
  await pushSubscriptionService.remove(
    getDb(c),
    requireOrgContext(c).userDbId,
    endpoint,
  );
  return c.body(null, 204);
});
