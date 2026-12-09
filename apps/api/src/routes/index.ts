import { OpenAPIHono } from "@hono/zod-openapi";
import { env } from "../env.js";
import { requireAuth, requireOrgAdmin } from "../core/middleware/auth.js";
import { locationParamMiddleware } from "../core/middleware/location-context.js";
import { requestContextMiddleware } from "../core/middleware/request-context.js";
import { dbMiddleware } from "../core/middleware/db.js";
import { checkRoutes } from "../modules/checks/check.routes.js";
import { employeeRoutes } from "../modules/employees/employee.routes.js";
import { formRoutes } from "../modules/forms/form.routes.js";
import { healthRoutes } from "../modules/health/health.routes.js";
import { locationRoutes } from "../modules/locations/location.routes.js";
import { organizationRoutes } from "../modules/organizations/organization.routes.js";
import { recordsRoutes } from "../modules/records/records.routes.js";
import { targetRoutes } from "../modules/targets/target.routes.js";
import { taskOccurrenceRoutes } from "../modules/task-occurrences/task-occurrence.routes.js";
import {
  onDemandRecordRoutes,
  recordWriteRoutes,
  taskRecordRoutes,
} from "../modules/task-records/task-record.routes.js";
import { taskTemplateRoutes } from "../modules/task-templates/task-template.routes.js";
import { tenantRoutes } from "../modules/tenant/tenant.routes.js";
import { todayRoutes } from "../modules/today/today.routes.js";
import { clerkWebhookRoutes } from "../modules/webhooks/clerk-webhook.routes.js";
import type { AppEnv } from "../types.js";

export const routes = new OpenAPIHono<AppEnv>();

routes.use("*", dbMiddleware);

if (env.NODE_ENV === "development") {
  const { registerDevDocs } = await import("../core/openapi/dev-docs.js");
  await registerDevDocs(routes);
}

routes.route("/health", healthRoutes);
routes.route("/webhooks", clerkWebhookRoutes);
// Non-Clerk: guarded by its own CRON_SECRET bearer check, not requireAuth.
routes.route("/internal/task-occurrences", taskOccurrenceRoutes);

function mountProtected(path: string, moduleRoutes: OpenAPIHono<AppEnv>): void {
  const protectedRouter = new OpenAPIHono<AppEnv>();
  protectedRouter.use("*", requireAuth);
  protectedRouter.use("*", requestContextMiddleware);
  protectedRouter.route("/", moduleRoutes);
  routes.route(path, protectedRouter);
}

function mountAdminProtected(
  path: string,
  moduleRoutes: OpenAPIHono<AppEnv>,
): void {
  const adminRouter = new OpenAPIHono<AppEnv>();
  adminRouter.use("*", requireAuth);
  adminRouter.use("*", requestContextMiddleware);
  adminRouter.use("*", requireOrgAdmin);
  adminRouter.route("/", moduleRoutes);
  routes.route(path, adminRouter);
}

function mountLocationScoped(
  path: string,
  moduleRoutes: OpenAPIHono<AppEnv>,
  adminOnly: boolean,
): void {
  const router = new OpenAPIHono<AppEnv>();
  router.use("*", requireAuth);
  router.use("*", requestContextMiddleware);
  if (adminOnly) {
    router.use("*", requireOrgAdmin);
  }
  router.use("*", locationParamMiddleware);
  router.route("/", moduleRoutes);
  routes.route(path, router);
}

mountProtected("/tenant", tenantRoutes);
mountAdminProtected("/organizations", organizationRoutes);
mountAdminProtected("/employees", employeeRoutes);
mountAdminProtected("/forms", formRoutes);
// Location-scoped routers before admin `/locations`, or Hono runs admin middleware on every `/locations/*` path.
mountLocationScoped("/locations/:locationId/targets", targetRoutes, true);
mountLocationScoped(
  "/locations/:locationId/task-templates",
  taskTemplateRoutes,
  true,
);
mountLocationScoped("/locations/:locationId/checks", checkRoutes, true);
mountLocationScoped("/locations/:locationId/records", recordsRoutes, true);
mountLocationScoped("/locations/:locationId/today", todayRoutes, false);
mountLocationScoped(
  "/locations/:locationId/today/occurrences",
  taskRecordRoutes,
  false,
);
mountLocationScoped(
  "/locations/:locationId/today/records",
  recordWriteRoutes,
  false,
);
mountLocationScoped(
  "/locations/:locationId/today/forms",
  onDemandRecordRoutes,
  false,
);
mountAdminProtected("/locations", locationRoutes);
