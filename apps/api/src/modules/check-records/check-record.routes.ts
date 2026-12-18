import { createRoute, OpenAPIHono } from "@hono/zod-openapi";
import {
  onDemandRecordInputSchema,
  onDemandCheckParamSchema,
  recordParamSchema,
  checkRecordInputSchema,
  checkRecordParamSchema,
  checkRecordResponseSchema,
} from "@haccp/shared";
import {
  defineRouteHandler,
  errorResponse,
  jsonResponse,
} from "../../core/openapi/route-factory.js";
import { bearerSecurity } from "../../core/openapi/responses.js";
import {
  getCurrentLocation,
  getCurrentOrganization,
  getDb,
  requireOrgContext,
} from "../../lib/context.js";
import type { AppEnv } from "../../types.js";
import { checkRecordService } from "./check-record.service.js";

export const checkRecordRoutes = new OpenAPIHono<AppEnv>();

const createRecordRoute = createRoute({
  method: "post",
  path: "/{occurrenceId}/record",
  tags: ["Check Records"],
  security: bearerSecurity,
  description:
    "Submit the first record for an occurrence. Any org member may record.",
  request: {
    params: checkRecordParamSchema,
    body: {
      content: { "application/json": { schema: checkRecordInputSchema } },
    },
  },
  responses: {
    201: jsonResponse(checkRecordResponseSchema, "Created"),
    400: errorResponse("Validation error"),
    401: errorResponse("Unauthorized"),
    403: errorResponse("Forbidden"),
    404: errorResponse("Not found"),
    409: errorResponse("Conflict"),
  },
});

/** Edits and voids address the record itself, so on-demand entries share them. */
export const recordWriteRoutes = new OpenAPIHono<AppEnv>();

/** On-demand entries are created against their check, since they have no schedule or occurrence. */
export const onDemandRecordRoutes = new OpenAPIHono<AppEnv>();

const createOnDemandRecordRoute = createRoute({
  method: "post",
  path: "/{checkId}/records",
  tags: ["Check Records"],
  security: bearerSecurity,
  description:
    "Log an entry for a check staff can log when needed. Any org member may record.",
  request: {
    params: onDemandCheckParamSchema,
    body: {
      content: { "application/json": { schema: onDemandRecordInputSchema } },
    },
  },
  responses: {
    201: jsonResponse(checkRecordResponseSchema, "Created"),
    400: errorResponse("Validation error"),
    401: errorResponse("Unauthorized"),
    403: errorResponse("Forbidden"),
    404: errorResponse("Not found"),
    409: errorResponse("The check changed since it was opened"),
  },
});

const updateRecordRoute = createRoute({
  method: "put",
  path: "/{recordId}",
  tags: ["Check Records"],
  security: bearerSecurity,
  description:
    "Edit the current value or reactivate a voided record. Any org member may record.",
  request: {
    params: recordParamSchema,
    body: {
      content: {
        "application/json": { schema: checkRecordInputSchema },
      },
    },
  },
  responses: {
    200: jsonResponse(checkRecordResponseSchema),
    400: errorResponse("Validation error"),
    401: errorResponse("Unauthorized"),
    403: errorResponse("Forbidden"),
    404: errorResponse("Not found"),
  },
});

const voidRecordRoute = createRoute({
  method: "delete",
  path: "/{recordId}",
  tags: ["Check Records"],
  security: bearerSecurity,
  description: "Undo the current record (soft void). Any org member may undo.",
  request: {
    params: recordParamSchema,
  },
  responses: {
    200: jsonResponse(checkRecordResponseSchema),
    401: errorResponse("Unauthorized"),
    403: errorResponse("Forbidden"),
    404: errorResponse("Not found"),
  },
});

checkRecordRoutes.openapi(
  createRecordRoute,
  defineRouteHandler(createRecordRoute, async (c) => {
    const { occurrenceId } = c.req.valid("param");
    const { id: locationId } = getCurrentLocation(c);
    const { userDbId } = requireOrgContext(c);
    const input = c.req.valid("json");

    const result = await checkRecordService.create(
      getDb(c),
      { locationId, occurrenceId, actorUserId: userDbId },
      input,
    );

    return c.json(result, 201);
  }),
);

onDemandRecordRoutes.openapi(
  createOnDemandRecordRoute,
  defineRouteHandler(createOnDemandRecordRoute, async (c) => {
    const { checkId } = c.req.valid("param");
    const { id: locationId } = getCurrentLocation(c);
    const { userDbId } = requireOrgContext(c);
    const organization = getCurrentOrganization(c);
    const input = c.req.valid("json");

    const result = await checkRecordService.createOnDemand(
      getDb(c),
      {
        locationId,
        checkId,
        actorUserId: userDbId,
        timeZone: organization.timezone,
      },
      input,
    );

    return c.json(result, 201);
  }),
);

recordWriteRoutes.openapi(
  updateRecordRoute,
  defineRouteHandler(updateRecordRoute, async (c) => {
    const { recordId } = c.req.valid("param");
    const { id: locationId } = getCurrentLocation(c);
    const { userDbId } = requireOrgContext(c);
    const input = c.req.valid("json");

    const result = await checkRecordService.update(
      getDb(c),
      { locationId, recordId, actorUserId: userDbId },
      input,
    );

    return c.json(result, 200);
  }),
);

recordWriteRoutes.openapi(
  voidRecordRoute,
  defineRouteHandler(voidRecordRoute, async (c) => {
    const { recordId } = c.req.valid("param");
    const { id: locationId } = getCurrentLocation(c);
    const { userDbId } = requireOrgContext(c);

    const result = await checkRecordService.remove(getDb(c), {
      locationId,
      recordId,
      actorUserId: userDbId,
    });

    return c.json(result, 200);
  }),
);
