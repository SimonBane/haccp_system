import { PageContainer } from "@/components/layout/page-container";
import { EmployeesManager } from "@/features/employees/employees-manager";
import { listEmployees } from "@/lib/api-client";

export default async function OrganizationEmployeesPage() {
  const employees = await listEmployees();

  return (
    <PageContainer width="content" className="md:pt-10">
      <EmployeesManager initial={employees} />
    </PageContainer>
  );
}
