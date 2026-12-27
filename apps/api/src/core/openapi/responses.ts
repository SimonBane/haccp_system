import { apiErrorSchema } from "@haccp/shared";
import type { z } from "zod";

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
