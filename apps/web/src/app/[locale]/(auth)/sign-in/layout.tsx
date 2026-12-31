import { Suspense, type ReactNode } from "react";
import { FreshSignIn } from "@/components/auth/fresh-sign-in";
import { CenteredShell } from "@/components/layout/centered-shell";

export default function SignInLayout({ children }: { children: ReactNode }) {
  return (
    <CenteredShell>
      <FreshSignIn />
      <Suspense>{children}</Suspense>
    </CenteredShell>
  );
}
