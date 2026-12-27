import type { ReactNode } from "react";
import { ClerkProvider } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import { getLocale } from "next-intl/server";
import { DashboardShellLayout } from "@/components/layout/dashboard-shell-layout";
import { redirect } from "@/i18n/navigation";

export default async function DashboardLayout({
  children,
}: {
  children: ReactNode;
}) {
  const { orgId, sessionStatus } = await auth.protect();

  if (sessionStatus !== "pending" && !orgId) {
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
