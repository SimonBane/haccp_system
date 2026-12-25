import { apiErrorSchema } from "@haccp/shared";
import type { RouteConfig, RouteHandler } from "@hono/zod-openapi";
import type { z } from "zod";
import type { AppEnv } from "../../types.js";

/** Unchecked handler cast: zod-openapi can't match workspace or generic schemas to its handler type. */
export function defineRouteHandler<R extends RouteConfig>(
  _route: R,
  handler: (c: Parameters<RouteHandler<R, AppEnv>>[0]) => unknown,
): never {
  return handler as never;
}

export const bearerSecurity = [{ Bearer: [] }];

export function errorResponse(description: string) {
  return {
    description,
    content: {
      "application/json": {
        schema: apiErrorSchema,
      },
    },
  };
}

/** Required, because an optional body lets an empty request skip its validation. */
export function jsonBody<T extends z.ZodType>(schema: T) {
  return {
    required: true,
    content: {
      "application/json": {
        schema,
      },
    },
  };
}

export function jsonResponse<T extends z.ZodType>(
  schema: T,
  description = "Success",
) {
  return {
    description,
    content: {
      "application/json": {
        schema,
      },
    },
  };
}
