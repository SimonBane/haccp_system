import { auth } from "@clerk/nextjs/server";
import { ORG_ROLE } from "@haccp/shared";
import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";

export async function requireOrgAdmin() {
  const { orgRole } = await auth.protect();

  if (orgRole !== ORG_ROLE.ADMIN) {
    const locale = await getLocale();
    redirect({ href: "/forbidden", locale });
  }
}
