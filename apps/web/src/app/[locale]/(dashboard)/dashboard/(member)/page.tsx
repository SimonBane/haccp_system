import { zonedDateString, currentInstant } from "@haccp/shared";
import {
  getTenantContext,
  getToday,
  resolveActiveLocationId,
} from "@/lib/api-client";
import { TodayView } from "@/features/today/today-view";

export default async function DashboardPage() {
  const { data: tenant } = await getTenantContext();
  const locationId = await resolveActiveLocationId(tenant);
  const today = await getToday(
    locationId,
    zonedDateString(currentInstant(), tenant.organization.timezone),
  );

  return (
    <div className="flex flex-1 flex-col">
      <TodayView
        initialData={today.data}
        initialDate={today.data.date}
        initialLocationId={locationId}
        initialNow={today.readAt}
      />
    </div>
  );
}
