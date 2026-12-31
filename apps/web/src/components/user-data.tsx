"use client";

import { useUser } from "@clerk/nextjs";
import Image from "next/image";
import { Avatar } from "@/components/ui/avatar";
import { Skeleton } from "@/components/ui/skeleton";
import { useTenant } from "@/features/tenant/tenant-provider";

export function UserData() {
  const { user: clerkUser } = useUser();
  const { user: pageUser } = useTenant();

  // Clerk's is the newest, but its script loads long after the page is on screen.
  const user = clerkUser
    ? {
        name: clerkUser.fullName ?? "",
        email: clerkUser.primaryEmailAddress?.emailAddress,
        imageUrl: clerkUser.imageUrl,
      }
    : pageUser && {
        name: `${pageUser.firstName} ${pageUser.lastName}`.trim(),
        email: pageUser.email,
        imageUrl: pageUser.imageUrl,
      };

  if (!user) {
    return (
      <>
        <Skeleton className="size-8 shrink-0 rounded-full" />
        <div className="grid flex-1 gap-1.5">
          <Skeleton className="h-3.5 w-24" />
          <Skeleton className="h-3 w-32" />
        </div>
      </>
    );
  }

  return (
    <>
      <Avatar className="size-8 rounded-full">
        {user.imageUrl ? (
          // AvatarImage waits for the browser before it draws anything.
          <Image
            src={user.imageUrl}
            alt={user.name}
            width={32}
            height={32}
            loading="eager"
            unoptimized
            className="aspect-square size-full rounded-full object-cover"
          />
        ) : null}
      </Avatar>

      <div className="grid flex-1 text-left text-sm leading-tight">
        <span className="truncate font-medium">{user.name}</span>
        <span className="truncate text-xs text-muted-foreground">
          {user.email}
        </span>
      </div>
    </>
  );
}
