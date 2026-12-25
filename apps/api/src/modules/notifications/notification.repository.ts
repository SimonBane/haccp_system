import { NOTIFICATION_KIND_VALUES } from "@haccp/shared";
import { and, desc, eq, inArray, isNull, or, sql } from "drizzle-orm";
import type { DbClient } from "../../core/db/client.js";
import {
  notifications,
  type NewNotification,
  type Notification,
} from "../../core/db/schema/index.js";
import type { AppMemberContext } from "../../types.js";

/** What a member may see; every read and every mark goes through it. */
function visibleTo({ membershipId, accessibleLocationIds }: AppMemberContext) {
  return and(
    eq(notifications.membershipId, membershipId),
    accessibleLocationIds
      ? or(
          isNull(notifications.locationId),
          inArray(notifications.locationId, accessibleLocationIds),
        )
      : undefined,
    inArray(notifications.kind, [...NOTIFICATION_KIND_VALUES]),
  );
}

const sortKey = sql`(${notifications.createdAt}, ${notifications.id})`;

// Compared inside the database: a time read into JavaScript loses its microseconds.
function sortKeyOf(
  db: DbClient,
  { membershipId }: AppMemberContext,
  id: string,
) {
  return db
    .select({ createdAt: notifications.createdAt, id: notifications.id })
    .from(notifications)
    .where(
      and(
        eq(notifications.id, id),
        eq(notifications.membershipId, membershipId),
      ),
    );
}

export const notificationRepository = {
  /** Skips a row whose recipient already has its dedupe key. Returns the new rows. */
  async insertMany(
    db: DbClient,
    rows: NewNotification[],
  ): Promise<Pick<Notification, "id" | "membershipId">[]> {
    if (rows.length === 0) return [];

    return db
      .insert(notifications)
      .values(rows)
      .onConflictDoNothing({
        target: [notifications.membershipId, notifications.dedupeKey],
      })
      .returning({
        id: notifications.id,
        membershipId: notifications.membershipId,
      });
  },

  async findPage(
    db: DbClient,
    member: AppMemberContext,
    { after, limit }: { after?: string; limit: number },
  ): Promise<Notification[]> {
    return db
      .select()
      .from(notifications)
      .where(
        and(
          visibleTo(member),
          after ? sql`${sortKey} < ${sortKeyOf(db, member, after)}` : undefined,
        ),
      )
      .orderBy(desc(notifications.createdAt), desc(notifications.id))
      .limit(limit);
  },

  async countUnread(db: DbClient, member: AppMemberContext): Promise<number> {
    const [row] = await db
      .select({ total: sql<number>`count(*)`.mapWith(Number) })
      .from(notifications)
      .where(and(visibleTo(member), isNull(notifications.readAt)));
    return row.total;
  },

  async findById(
    db: DbClient,
    member: AppMemberContext,
    id: string,
  ): Promise<Notification | null> {
    const [row] = await db
      .select()
      .from(notifications)
      .where(and(visibleTo(member), eq(notifications.id, id)));
    return row ?? null;
  },

  /** False when it was read already, or isn't there for this member. */
  async markRead(
    db: DbClient,
    member: AppMemberContext,
    id: string,
  ): Promise<boolean> {
    const rows = await db
      .update(notifications)
      .set({ readAt: sql`now()` })
      .where(
        and(
          visibleTo(member),
          eq(notifications.id, id),
          isNull(notifications.readAt),
        ),
      )
      .returning({ id: notifications.id });
    return rows.length > 0;
  },

  /** Returns how many were unread. */
  async markAllRead(
    db: DbClient,
    member: AppMemberContext,
    upTo: string,
  ): Promise<number> {
    const result = await db
      .update(notifications)
      .set({ readAt: sql`now()` })
      .where(
        and(
          visibleTo(member),
          isNull(notifications.readAt),
          sql`${sortKey} <= ${sortKeyOf(db, member, upTo)}`,
        ),
      );
    return result.count;
  },

  async deleteOlderThan(db: DbClient, days: number): Promise<number> {
    const result = await db
      .delete(notifications)
      .where(
        sql`${notifications.createdAt} < now() - make_interval(days => ${days})`,
      );
    return result.count;
  },
};
