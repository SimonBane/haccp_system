"use client";

import { Button } from "@/components/ui/button";
import { useSignOut } from "@/lib/auth/use-sign-out";

type Props = {
  label: string;
  testId?: string;
};

export function SignOutButton({ label, testId }: Props) {
  const signOut = useSignOut();

  return (
    <Button
      variant="outline"
      data-testid={testId}
      onClick={() => void signOut()}
    >
      {label}
    </Button>
  );
}
