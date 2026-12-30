import {
  getTenantContext,
  listTargets,
  resolveActiveLocationId,
} from "@/lib/api-client";
import { PageContainer } from "@/components/layout/page-container";
import { TargetsManager } from "@/features/targets/targets-manager";

export default async function TargetsPage() {
  const tenant = await getTenantContext();
  const locationId = await resolveActiveLocationId(tenant);
  const targets = await listTargets(locationId);

  return (
    <PageContainer width="content" className="md:pt-10">
      <TargetsManager
        initialItems={targets.items}
        initialLocationId={locationId}
      />
    </PageContainer>
  );
}
