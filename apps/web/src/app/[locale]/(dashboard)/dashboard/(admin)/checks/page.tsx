import { setRequestLocale } from "next-intl/server";
import { PageContainer } from "@/components/layout/page-container";
import { ChecksManager } from "@/features/checks/checks-manager";
import { type Locale } from "@/i18n/routing";
import {
  getTenantContext,
  listChecks,
  resolveActiveLocationId,
} from "@/lib/api-client";

export default async function ChecksPage({
  params,
}: {
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale as Locale);

  const tenant = await getTenantContext();
  const locationId = await resolveActiveLocationId(tenant);
  const checks = await listChecks(locationId);

  return (
    <PageContainer width="content" className="md:pt-10">
      <ChecksManager
        initialChecks={checks.items}
        initialLocationId={locationId}
      />
    </PageContainer>
  );
}
