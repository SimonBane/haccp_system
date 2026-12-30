import { Suspense, type ReactNode } from "react";
import { ClerkProvider } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import { getLocale } from "next-intl/server";
import { DashboardFrame } from "@/components/layout/dashboard-frame";
import { DashboardShellLayout } from "@/components/layout/dashboard-shell-layout";
import { redirect } from "@/i18n/navigation";

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense fallback={<DashboardFrame />}>
      <SignedInDashboard>{children}</SignedInDashboard>
    </Suspense>
  );
}

async function SignedInDashboard({ children }: { children: ReactNode }) {
  const { orgId } = await auth.protect();

  if (!orgId) {
    redirect({
      href: "/no-organization",
      locale: await getLocale(),
    });
  }

  return (
    // Who is signed in comes with the page, so it can be read before Clerk's script loads.
    <ClerkProvider dynamic>
      <DashboardShellLayout>{children}</DashboardShellLayout>
    </ClerkProvider>
  );
}
