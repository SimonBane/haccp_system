import { Suspense } from "react";
import { AcceptInvitationContent } from "@/components/auth/accept-invitation-content";
import { FullPageLoader } from "@/components/layout/full-page-loader";

export default function AcceptInvitationPage() {
  return (
    <Suspense fallback={<FullPageLoader />}>
      <AcceptInvitationContent />
    </Suspense>
  );
}
