import {
  defaultRecordsDateRange,
  zonedDateString,
  currentInstant,
  instantToIso,
} from "@haccp/shared";
import { PageContainer } from "@/components/layout/page-container";
import { RecordsView } from "@/features/records/records-view";
import { defaultRecordsQueryString } from "@/features/records/lib/records-grid-config";
import {
  getRecordsPage,
  getTenantContext,
  resolveActiveLocationId,
} from "@/lib/api-client";

export default async function RecordsPage() {
  const tenant = await getTenantContext();
  const locationId = await resolveActiveLocationId(tenant);
  // Server renders run in UTC on Vercel, so "today" must come from the org zone.
  const now = currentInstant();
  const today = zonedDateString(now, tenant.organization.timezone);
  const range = defaultRecordsDateRange(today);
  const initialPage = await getRecordsPage(
    locationId,
    defaultRecordsQueryString(range),
  );

  return (
    <PageContainer width="content">
      <RecordsView
        initialPage={initialPage}
        initialLocationId={locationId}
        initialRange={range}
        initialNow={instantToIso(now)}
        today={today}
      />
    </PageContainer>
  );
}
