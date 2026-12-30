import { listEmployees } from "@/lib/api-client";
import { PageContainer } from "@/components/layout/page-container";
import { EmployeesManager } from "@/features/employees/employees-manager";

export default async function OrganizationEmployeesPage() {
  const employees = await listEmployees();

  return (
    <PageContainer width="content" className="md:pt-10">
      <EmployeesManager
        initialItems={employees.data.items}
        initialReadAt={employees.readAt}
      />
    </PageContainer>
  );
}
