import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  checkListResponseSchema,
  checkResponseSchema,
  createCheckSchema,
  formIdParamSchema,
  updateCheckSchema,
} from "@haccp/shared";
import type { Context } from "hono";
import {
  bearerSecurity,
  defineRouteHandler,
  errorResponse,
  jsonResponse,
} from "../../core/openapi/responses.js";
import {
  getCurrentLocation,
  getCurrentOrganization,
  getDb,
  requireOrgContext,
} from "../../lib/context.js";
import type { AppEnv } from "../../types.js";
import { checkService, type CheckScope } from "./check.service.js";

export const checkRoutes = new OpenAPIHono<AppEnv>();

const TAG = "Checks";

function scopeOf(c: Context<AppEnv>): CheckScope {
  return {
    organizationId: requireOrgContext(c).organizationId,
    locationId: getCurrentLocation(c).id,
    timeZone: getCurrentOrganization(c).timezone,
  };
}

const listRouteDef = createRoute({
  method: "get",
  path: "/",
  tags: [TAG],
  security: bearerSecurity,
  description: "This location's checks, each with its schedules.",
  responses: {
    200: jsonResponse(checkListResponseSchema),
    401: errorResponse("Unauthorized"),
    403: errorResponse("Forbidden"),
    404: errorResponse("Not found"),
  },
});

const getRouteDef = createRoute({
  method: "get",
  path: "/{formId}",
  tags: [TAG],
  security: bearerSecurity,
  request: { params: formIdParamSchema },
  responses: {
    200: jsonResponse(checkResponseSchema),
    400: errorResponse("Validation error"),
    401: errorResponse("Unauthorized"),
    403: errorResponse("Forbidden"),
    404: errorResponse("Not found"),
  },
});

const deleteRouteDef = createRoute({
  method: "delete",
  path: "/{formId}",
  tags: [TAG],
  security: bearerSecurity,
  description: "Archives the check with its schedules; past records keep it.",
  request: { params: formIdParamSchema },
  responses: {
    204: { description: "Archived" },
    400: errorResponse("Validation error"),
    401: errorResponse("Unauthorized"),
    403: errorResponse("Forbidden"),
    404: errorResponse("Not found"),
  },
});

const createRouteDef = createRoute({
  method: "post",
  path: "/",
  tags: [TAG],
  security: bearerSecurity,
  description:
    "Creates a check — its form, first version and this location's schedules — in one transaction.",
  request: {
    body: { content: { "application/json": { schema: createCheckSchema } } },
  },
  responses: {
    201: jsonResponse(checkResponseSchema, "Created"),
    400: errorResponse("Validation error"),
    401: errorResponse("Unauthorized"),
    403: errorResponse("Forbidden"),
    404: errorResponse("Not found"),
    409: errorResponse("Conflict"),
  },
});

const saveRouteDef = createRoute({
  method: "put",
  path: "/{formId}",
  tags: [TAG],
  security: bearerSecurity,
  description:
    "Saves a check and this location's schedules in one transaction, publishing a version only when its fields changed.",
  request: {
    params: formIdParamSchema,
    body: { content: { "application/json": { schema: updateCheckSchema } } },
  },
  responses: {
    200: jsonResponse(checkResponseSchema),
    400: errorResponse("Validation error"),
    401: errorResponse("Unauthorized"),
    403: errorResponse("Forbidden"),
    404: errorResponse("Not found"),
    409: errorResponse("Conflict"),
  },
});

checkRoutes.openapi(
  listRouteDef,
  defineRouteHandler(listRouteDef, async (c) => {
    return c.json(await checkService.list(getDb(c), scopeOf(c)), 200);
  }),
);

checkRoutes.openapi(
  getRouteDef,
  defineRouteHandler(getRouteDef, async (c) => {
    const { formId } = c.req.valid("param");
    return c.json(await checkService.get(getDb(c), scopeOf(c), formId), 200);
  }),
);

checkRoutes.openapi(
  deleteRouteDef,
  defineRouteHandler(deleteRouteDef, async (c) => {
    const { formId } = c.req.valid("param");
    await checkService.delete(getDb(c), scopeOf(c), formId);
    return c.body(null, 204);
  }),
);

checkRoutes.openapi(
  createRouteDef,
  defineRouteHandler(createRouteDef, async (c) => {
    const created = await checkService.create(
      getDb(c),
      scopeOf(c),
      c.req.valid("json"),
    );
    return c.json(created, 201);
  }),
);

checkRoutes.openapi(
  saveRouteDef,
  defineRouteHandler(saveRouteDef, async (c) => {
    const { formId } = c.req.valid("param");
    const saved = await checkService.update(
      getDb(c),
      scopeOf(c),
      formId,
      c.req.valid("json"),
    );
    return c.json(saved, 200);
  }),
);
