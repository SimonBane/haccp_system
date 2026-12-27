import type { RouteConfig } from "@hono/zod-openapi";
import { describe, expect, it } from "vitest";
import type { z } from "zod";
import { routes } from "./index.js";

function bodySchema(route: RouteConfig): z.ZodType {
  const media = route.request?.body?.content["application/json"];
  if (!media || !("schema" in media)) throw new Error("no JSON body");
  return media.schema as z.ZodType;
}

describe("routes", () => {
  // An optional body is not validated when it is missing: the handler gets {}.
  it("only leave a body optional where an empty one is valid", () => {
    const withBody = routes.openAPIRegistry.definitions
      .filter((definition) => definition.type === "route")
      .map(({ route }): RouteConfig => route)
      .filter((route) => route.request?.body);
    const unchecked = withBody
      .filter((route) => !route.request?.body?.required)
      .filter((route) => !bodySchema(route).safeParse({}).success)
      .map((route) => `${route.method} ${route.path}`);

    expect(withBody.length).toBeGreaterThan(0);
    expect(unchecked).toEqual([]);
  });
});
