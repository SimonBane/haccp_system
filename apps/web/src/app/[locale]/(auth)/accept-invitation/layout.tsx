import { Suspense, type ReactNode } from "react";
import { CenteredShell } from "@/components/layout/centered-shell";

export default function AcceptInvitationLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <CenteredShell>
      <Suspense>{children}</Suspense>
    </CenteredShell>
  );
}
