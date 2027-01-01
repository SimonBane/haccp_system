import { OpenAPIHono } from "@hono/zod-openapi";
import { requireAuth, requireOrgAdmin } from "../core/middleware/auth.js";
import { dbMiddleware } from "../core/middleware/db.js";
import { locationParamMiddleware } from "../core/middleware/location-context.js";
import { requestContextMiddleware } from "../core/middleware/request-context.js";
import { env } from "../env.js";
import { checkOccurrenceRoutes } from "../modules/check-occurrences/check-occurrence.routes.js";
import {
  onDemandRecordRoutes,
  recordWriteRoutes,
  checkRecordRoutes,
} from "../modules/check-records/check-record.routes.js";
import { checkRoutes } from "../modules/checks/check.routes.js";
import { employeeRoutes } from "../modules/employees/employee.routes.js";
import { healthRoutes } from "../modules/health/health.routes.js";
import { locationRoutes } from "../modules/locations/location.routes.js";
import { notificationSettingsRoutes } from "../modules/notification-settings/notification-settings.routes.js";
import { notificationJobRoutes } from "../modules/notifications/notification-job.routes.js";
import { notificationRoutes } from "../modules/notifications/notification.routes.js";
import { organizationRoutes } from "../modules/organizations/organization.routes.js";
import { pushSubscriptionRoutes } from "../modules/push-subscriptions/push-subscription.routes.js";
import { recordsRoutes } from "../modules/records/records.routes.js";
import { targetRoutes } from "../modules/targets/target.routes.js";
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
routes.route("/internal/check-occurrences", checkOccurrenceRoutes);
routes.route("/internal/notifications", notificationJobRoutes);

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
mountProtected("/notifications", notificationRoutes);
mountProtected("/notification-settings", notificationSettingsRoutes);
mountProtected("/push-subscriptions", pushSubscriptionRoutes);
mountAdminProtected("/organizations", organizationRoutes);
mountAdminProtected("/employees", employeeRoutes);
// Location-scoped routers before admin `/locations`, or Hono runs admin middleware on every `/locations/*` path.
mountLocationScoped("/locations/:locationId/targets", targetRoutes, true);
mountLocationScoped("/locations/:locationId/checks", checkRoutes, true);
mountLocationScoped("/locations/:locationId/records", recordsRoutes, true);
mountLocationScoped("/locations/:locationId/today", todayRoutes, false);
mountLocationScoped(
  "/locations/:locationId/today/occurrences",
  checkRecordRoutes,
  false,
);
mountLocationScoped(
  "/locations/:locationId/today/records",
  recordWriteRoutes,
  false,
);
mountLocationScoped(
  "/locations/:locationId/today/checks",
  onDemandRecordRoutes,
  false,
);
mountAdminProtected("/locations", locationRoutes);
