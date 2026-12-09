import { setRequestLocale } from "next-intl/server";
import { PageContainer } from "@/components/layout/page-container";
import { ChecksManager } from "@/features/checks/checks-manager";
import { type Locale } from "@/i18n/routing";
import {
  getTenantContext,
  listForms,
  listTaskTemplates,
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
  const [forms, schedules] = await Promise.all([
    listForms(),
    listTaskTemplates(locationId),
  ]);

  return (
    <PageContainer width="content">
      <ChecksManager
        initialForms={forms.items}
        initialSchedules={schedules.items}
        initialLocationId={locationId}
      />
    </PageContainer>
  );
}
