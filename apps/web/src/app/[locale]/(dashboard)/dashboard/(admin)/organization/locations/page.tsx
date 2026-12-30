import { getTenantContext } from "@/lib/api-client";
import { redirect } from "next/navigation";
import { PageContainer } from "@/components/layout/page-container";
import { LocationsManager } from "@/features/locations/locations-manager";

export default async function OrganizationLocationsPage() {
  const { data: tenant, readAt } = await getTenantContext();

  if (!tenant.organization.multipleLocationsEnabled) {
    redirect("/dashboard/organization");
  }

  // Same list as `tenant.locations`; `getTenantContext` is already cached per render.
  return (
    <PageContainer width="content">
      <LocationsManager
        initialItems={tenant.locations}
        initialReadAt={readAt}
      />
    </PageContainer>
  );
}
