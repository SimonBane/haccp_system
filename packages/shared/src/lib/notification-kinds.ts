import { z } from "zod";
import type { AppLocale } from "./locale-path.js";

/** Carries the id in the address a push opens. public/sw.js reads it too. */
export const NOTIFICATION_PARAM = "notification";

/** What the API pushes and public/sw.js shows. */
export type PushPayload = {
  title: string;
  body: string;
  url: string;
  tag: string;
  lang: AppLocale;
};

export const NOTIFICATION_KIND = {
  TEST: "test",
  CHECK_REMINDER: "check_reminder",
} as const;

export type NotificationKind =
  (typeof NOTIFICATION_KIND)[keyof typeof NOTIFICATION_KIND];

export const NOTIFICATION_KIND_VALUES: readonly NotificationKind[] =
  Object.values(NOTIFICATION_KIND);

type NotificationText = { title: string; body: string };

// Data is stored as JSON and read back, so it may only hold what survives that.
export function defineKind<
  TData extends z.ZodObject & z.ZodType<Record<string, z.core.util.JSONType>>,
>({
  data,
  pushLifetimeMinutes,
  texts,
}: {
  data: TData;
  /** How long a push service keeps trying to deliver it. */
  pushLifetimeMinutes: number;
  texts: Record<AppLocale, (data: z.infer<TData>) => NotificationText>;
}) {
  return {
    data,
    pushLifetimeMinutes,
    render(value: unknown, locale: AppLocale): NotificationText | null {
      const parsed = data.safeParse(value);
      return parsed.success ? texts[locale](parsed.data) : null;
    },
  };
}

const NOTIFICATION_KINDS = {
  [NOTIFICATION_KIND.TEST]: defineKind({
    data: z.object({}),
    pushLifetimeMinutes: 60,
    texts: {
      bg: () => ({
        title: "Тестово известие",
        body: "Известията работят на това устройство.",
      }),
      en: () => ({
        title: "Test notification",
        body: "Notifications work on this device.",
      }),
    },
  }),
  [NOTIFICATION_KIND.CHECK_REMINDER]: defineKind({
    data: z.object({
      scheduledTime: z.string(),
      checkNames: z.array(z.string()).min(1),
    }),
    pushLifetimeMinutes: 30,
    texts: {
      bg: ({ scheduledTime, checkNames }) =>
        checkNames.length === 1
          ? { title: checkNames[0], body: `Насрочена за ${scheduledTime}` }
          : {
              title: `${checkNames.length} проверки, насрочени за ${scheduledTime}`,
              body: checkNames.join(", "),
            },
      en: ({ scheduledTime, checkNames }) =>
        checkNames.length === 1
          ? { title: checkNames[0], body: `Scheduled for ${scheduledTime}` }
          : {
              title: `${checkNames.length} checks scheduled for ${scheduledTime}`,
              body: checkNames.join(", "),
            },
    },
  }),
} satisfies Record<NotificationKind, ReturnType<typeof defineKind>>;

export type NotificationData<K extends NotificationKind> = z.infer<
  (typeof NOTIFICATION_KINDS)[K]["data"]
>;

export function parseNotificationData<K extends NotificationKind>(
  kind: K,
  data: unknown,
): NotificationData<K> {
  // Keyed by K so TypeScript ties each schema to its own kind.
  const kinds: {
    [P in NotificationKind]: { data: z.ZodType<NotificationData<P>> };
  } = NOTIFICATION_KINDS;
  return kinds[kind].data.parse(data);
}

// hasOwn, not `in`: the kind is outside input, and "toString" is no kind.
export function isNotificationKind(kind: string): kind is NotificationKind {
  return Object.hasOwn(NOTIFICATION_KINDS, kind);
}

/** Null for a kind this version doesn't know, or data that doesn't fit it. */
export function renderNotification(
  kind: string,
  data: unknown,
  locale: AppLocale,
): NotificationText | null {
  return isNotificationKind(kind)
    ? NOTIFICATION_KINDS[kind].render(data, locale)
    : null;
}

export function notificationPushLifetimeMinutes(
  kind: NotificationKind,
): number {
  return NOTIFICATION_KINDS[kind].pushLifetimeMinutes;
}
