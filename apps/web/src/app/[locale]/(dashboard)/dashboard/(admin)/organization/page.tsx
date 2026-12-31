import { getTenantContextFresh } from "@/lib/api-client";
import { PageContainer } from "@/components/layout/page-container";
import { OrganizationSettingsForm } from "@/features/organization/organization-settings-form";

export default async function OrganizationPage() {
  const { data: tenant } = await getTenantContextFresh();

  return (
    <PageContainer width="narrow">
      <OrganizationSettingsForm initialOrganization={tenant.organization} />
    </PageContainer>
  );
}
