import { PageContainer } from "@/components/layout/page-container";
import { ChecksManager } from "@/features/checks/checks-manager";
import {
  getTenantContext,
  listChecks,
  resolveActiveLocationId,
} from "@/lib/api-client";

export default async function ChecksPage() {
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
