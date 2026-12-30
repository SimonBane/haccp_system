import { zonedDateString, currentInstant, instantToIso } from "@haccp/shared";
import {
  getTenantContext,
  getToday,
  resolveActiveLocationId,
} from "@/lib/api-client";
import { TodayView } from "@/features/today/today-view";

export default async function DashboardPage() {
  const tenant = await getTenantContext();
  const locationId = await resolveActiveLocationId(tenant);
  const now = currentInstant();
  const today = await getToday(
    locationId,
    zonedDateString(now, tenant.organization.timezone),
  );

  return (
    <div className="flex flex-1 flex-col">
      <TodayView
        initialData={today}
        initialDate={today.date}
        initialLocationId={locationId}
        initialNow={instantToIso(now)}
      />
    </div>
  );
}
