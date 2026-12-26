import { and, count, eq, inArray, isNull, lte, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { DbClient } from "../../core/db/client.js";
import {
  locations,
  notificationDeliveries,
  notifications,
  notificationSettings,
  organizationMemberships,
  organizations,
  pushSubscriptions,
  users,
  type NewNotificationDelivery,
} from "../../core/db/schema/index.js";
import {
  hasAccessTo,
  isActiveMember,
} from "../memberships/recipient.repository.js";
import { settingsColumns } from "../notification-settings/notification-settings.repository.js";

type DeliveryProgress = Partial<
  Pick<
    NewNotificationDelivery,
    "attempts" | "nextAttemptAt" | "sentAt" | "failedAt"
  >
>;

export const deliveryRepository = {
  /** One delivery per device of each notification's person. Returns how many. */
  async createFor(db: DbClient, notificationIds: string[]): Promise<number> {
    if (notificationIds.length === 0) return 0;

    const devices = db
      .select({
        notificationId: notifications.id,
        pushSubscriptionId: pushSubscriptions.id,
      })
      .from(notifications)
      .innerJoin(
        organizationMemberships,
        eq(notifications.membershipId, organizationMemberships.id),
      )
      .innerJoin(
        pushSubscriptions,
        eq(organizationMemberships.userId, pushSubscriptions.userId),
      )
      .where(inArray(notifications.id, notificationIds))
      // Skips a device removed meanwhile, whose foreign key would fail the feature.
      .for("key share", { of: pushSubscriptions });

    const { notificationId, pushSubscriptionId } = notificationDeliveries;
    const result = await db.execute(
      sql`insert into ${notificationDeliveries}
        (${sql.identifier(notificationId.name)}, ${sql.identifier(pushSubscriptionId.name)})
        ${devices}`,
    );
    return result.count;
  },

  /** Each due delivery goes to one caller, and is due again in a minute unless recorded. */
  async takeDue(db: DbClient, limit: number): Promise<string[]> {
    // A CTE, because Postgres may run a plain subquery twice and take more than the limit.
    const due = db.$with("due").as(
      db
        .select({ id: notificationDeliveries.id })
        .from(notificationDeliveries)
        .where(
          and(
            isNull(notificationDeliveries.sentAt),
            isNull(notificationDeliveries.failedAt),
            lte(notificationDeliveries.nextAttemptAt, sql`now()`),
          ),
        )
        .orderBy(notificationDeliveries.nextAttemptAt)
        .limit(limit)
        .for("update", { skipLocked: true }),
    );

    const rows = await db
      .with(due)
      .update(notificationDeliveries)
      .set({ nextAttemptAt: sql`now() + interval '1 minute'` })
      .from(due)
      .where(eq(notificationDeliveries.id, due.id))
      .returning({ id: notificationDeliveries.id });
    return rows.map((row) => row.id);
  },

  /** What a push needs, with the person's access and settings as they are now. */
  async findForSending(db: DbClient, ids: string[]) {
    const site = alias(locations, "site");
    // The web app too names a location only to someone with several.
    const reachable = db
      .select({ total: count() })
      .from(site)
      .where(
        and(
          eq(site.organizationId, organizationMemberships.organizationId),
          hasAccessTo(db, site.id),
        ),
      );

    return db
      .select({
        id: notificationDeliveries.id,
        attempts: notificationDeliveries.attempts,
        notification: {
          id: notifications.id,
          membershipId: notifications.membershipId,
          kind: notifications.kind,
          data: notifications.data,
          createdAt: notifications.createdAt,
          readAt: notifications.readAt,
          locationName: sql<
            string | null
          >`case when ${organizations.multipleLocationsEnabled} and ${reachable} > 1 then ${locations.name} end`,
        },
        device: {
          id: pushSubscriptions.id,
          endpoint: pushSubscriptions.endpoint,
          p256dh: pushSubscriptions.p256dh,
          auth: pushSubscriptions.auth,
          locale: pushSubscriptions.locale,
        },
        hasAccess: sql<boolean>`${and(
          eq(pushSubscriptions.userId, users.id),
          isActiveMember(),
          or(
            isNull(notifications.locationId),
            hasAccessTo(db, notifications.locationId),
          ),
        )}`,
        timeZone: organizations.timezone,
        ...settingsColumns(db, users.id),
      })
      .from(notificationDeliveries)
      .innerJoin(
        notifications,
        eq(notificationDeliveries.notificationId, notifications.id),
      )
      .innerJoin(
        pushSubscriptions,
        eq(notificationDeliveries.pushSubscriptionId, pushSubscriptions.id),
      )
      .innerJoin(
        organizationMemberships,
        eq(notifications.membershipId, organizationMemberships.id),
      )
      .innerJoin(users, eq(organizationMemberships.userId, users.id))
      .innerJoin(
        organizations,
        eq(organizationMemberships.organizationId, organizations.id),
      )
      .leftJoin(locations, eq(notifications.locationId, locations.id))
      .leftJoin(notificationSettings, eq(notificationSettings.userId, users.id))
      .where(inArray(notificationDeliveries.id, ids));
  },

  async record(
    db: DbClient,
    id: string,
    progress: DeliveryProgress,
  ): Promise<void> {
    await db
      .update(notificationDeliveries)
      .set(progress)
      .where(eq(notificationDeliveries.id, id));
  },
};

export type DeliveryToSend = Awaited<
  ReturnType<typeof deliveryRepository.findForSending>
>[number];
