import { z } from "zod";

export const notificationResponseSchema = z.object({
  id: z.uuid(),
  /** A plain string: a browser tab can be older than the API. */
  kind: z.string(),
  data: z.record(z.string(), z.unknown()),
  locationId: z.uuid().nullable(),
  createdAt: z.iso.datetime(),
  readAt: z.iso.datetime().nullable(),
});

export type NotificationResponse = z.infer<typeof notificationResponseSchema>;

export const notificationListQuerySchema = z.object({
  cursor: z.uuid().optional(),
});

export const notificationListResponseSchema = z.object({
  items: z.array(notificationResponseSchema),
  unreadCount: z.int().nonnegative(),
  nextCursor: z.uuid().nullable(),
});

export type NotificationListResponse = z.infer<
  typeof notificationListResponseSchema
>;

export const markAllNotificationsReadSchema = z.object({
  /** The newest notification the person has seen; later ones stay unread. */
  upTo: z.uuid(),
});
