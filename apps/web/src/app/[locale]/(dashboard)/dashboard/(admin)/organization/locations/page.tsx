import { redirect } from "next/navigation";
import { PageContainer } from "@/components/layout/page-container";
import { LocationsManager } from "@/features/locations/locations-manager";
import { getTenantContext } from "@/lib/api-client";

export default async function OrganizationLocationsPage() {
  const { data: tenant, readAt } = await getTenantContext();

  if (!tenant.organization.multipleLocationsEnabled) {
    redirect("/dashboard/organization");
  }

  // Same list as `tenant.locations`; `getTenantContext` is already cached per render.
  return (
    <PageContainer width="content">
      <LocationsManager initial={{ data: tenant.locations, readAt }} />
    </PageContainer>
  );
}
