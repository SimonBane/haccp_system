import { createMiddleware } from "hono/factory";
import type { AppEnv } from "../../types.js";
import { db } from "../db/client.js";

export const dbMiddleware = createMiddleware<AppEnv>(async (c, next) => {
  c.set("db", db);
  await next();
});
