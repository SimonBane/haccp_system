import type { StarterCheck } from "@haccp/shared";
import { getTranslations } from "next-intl/server";
import { PageContainer } from "@/components/layout/page-container";
import { CheckCreateView } from "@/features/checks/components/create/check-create-view";
import {
  getCheck,
  getTenantContext,
  listTargets,
  resolveActiveLocationId,
} from "@/lib/api-client";

export default async function NewCheckPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string | string[] }>;
}) {
  const { from } = await searchParams;
  const { data: tenant } = await getTenantContext();
  const locationId = await resolveActiveLocationId(tenant);
  const [source, targets] = await Promise.all([
    typeof from === "string" ? getCheck(locationId, from) : null,
    listTargets(locationId),
  ]);
  const original = source?.check ?? null;
  const t = await getTranslations("ChecksPage");

  const duplicateOf: StarterCheck | null = original
    ? {
        key: original.id,
        name: t("duplicateSuggestedName", { name: original.name }),
        description: "",
        category: original.category,
        appliesTo: original.appliesTo,
        definition: original.latestVersion.definition,
      }
    : null;

  return (
    <PageContainer width="full" className="md:pt-0">
      <CheckCreateView
        duplicateOf={duplicateOf}
        initialTargets={targets.data.items}
        initialTargetsReadAt={targets.readAt}
        initialLocationId={locationId}
      />
    </PageContainer>
  );
}
