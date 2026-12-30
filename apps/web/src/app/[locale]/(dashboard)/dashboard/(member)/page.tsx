import {
  addCalendarDays,
  currentInstant,
  zonedDateString,
} from "@haccp/shared";
import {
  getTenantContext,
  getToday,
  resolveActiveLocationId,
} from "@/lib/api-client";
import { TodayView } from "@/features/today/today-view";

export default async function DashboardPage() {
  const { data: tenant } = await getTenantContext();
  const locationId = await resolveActiveLocationId(tenant);
  const date = zonedDateString(currentInstant(), tenant.organization.timezone);
  const [today, yesterday] = await Promise.all([
    getToday(locationId, date),
    // Only for the hint above the list: the browser asks again if this fails.
    getToday(locationId, addCalendarDays(date, -1)).catch(() => undefined),
  ]);

  return (
    <div className="flex flex-1 flex-col">
      <TodayView
        initialData={today.data}
        initialYesterday={yesterday?.data}
        initialDate={today.data.date}
        initialLocationId={locationId}
        initialNow={today.readAt}
      />
    </div>
  );
}
