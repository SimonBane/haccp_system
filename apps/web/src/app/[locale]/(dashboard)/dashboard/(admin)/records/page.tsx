import {
  defaultRecordsDateRange,
  zonedDateString,
  currentInstant,
} from "@haccp/shared";
import { PageContainer } from "@/components/layout/page-container";
import { defaultRecordsQueryString } from "@/features/records/lib/records-grid-config";
import { RecordsView } from "@/features/records/records-view";
import {
  getRecordsPage,
  getTenantContext,
  resolveActiveLocationId,
} from "@/lib/api-client";

export default async function RecordsPage() {
  const { data: tenant } = await getTenantContext();
  const locationId = await resolveActiveLocationId(tenant);
  // Server renders run in UTC on Vercel, so "today" must come from the org zone.
  const today = zonedDateString(currentInstant(), tenant.organization.timezone);
  const range = defaultRecordsDateRange(today);
  const firstPage = await getRecordsPage(
    locationId,
    defaultRecordsQueryString(range),
  );

  return (
    <PageContainer width="content">
      <RecordsView
        initial={firstPage}
        initialLocationId={locationId}
        initialRange={range}
      />
    </PageContainer>
  );
}
