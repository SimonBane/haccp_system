import { z } from "zod";
import { organizationLocaleSchema } from "./organization.js";

const PUSH_SERVICE_HOSTS = [
  "fcm.googleapis.com",
  "jmt17.google.com",
  "updates.push.services.mozilla.com",
];
const PUSH_SERVICE_DOMAINS = [".push.apple.com", ".notify.windows.com"];
// URL keeps characters like ' or { in a host, which another parser may read as its end.
const PLAIN_HOST_NAME = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;

// Our server calls this address, so anything but a known push service is refused.
function isPushServiceEndpoint(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);

  return (
    // Only the parsed form, so what is stored and called is exactly what was checked.
    url.href === value &&
    url.protocol === "https:" &&
    url.port === "" &&
    url.username === "" &&
    url.password === "" &&
    PLAIN_HOST_NAME.test(url.hostname) &&
    (PUSH_SERVICE_HOSTS.includes(url.hostname) ||
      PUSH_SERVICE_DOMAINS.some((domain) => url.hostname.endsWith(domain)))
  );
}

const endpointSchema = z
  .string()
  .max(2048)
  .refine(isPushServiceEndpoint, "Not a known push service");

const keySchema = z.base64url().min(1).max(100);

export const pushSubscriptionInputSchema = z.object({
  endpoint: endpointSchema,
  keys: z.object({ p256dh: keySchema, auth: keySchema }),
  locale: organizationLocaleSchema,
});

export type PushSubscriptionInput = z.infer<typeof pushSubscriptionInputSchema>;

export const pushSubscriptionRemoveSchema = z.object({
  endpoint: endpointSchema,
});
