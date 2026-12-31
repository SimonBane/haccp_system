import { auth } from "@clerk/nextjs/server";
import { ORG_ROLE } from "@haccp/shared";
import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import type { Locale } from "@/i18n/routing";

/** Route handlers pass `locale`: only pages can read it from the address. */
export async function requireOrgAdmin(locale?: Locale) {
  const { orgRole } = await auth.protect();

  if (orgRole !== ORG_ROLE.ADMIN) {
    redirect({ href: "/forbidden", locale: locale ?? (await getLocale()) });
  }
}
