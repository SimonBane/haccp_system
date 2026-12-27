"use client";

import { useUser } from "@clerk/nextjs";
import { Avatar, AvatarImage } from "@/components/ui/avatar";
import { Skeleton } from "@/components/ui/skeleton";

export function UserData() {
  const { isLoaded, user } = useUser();

  if (!isLoaded) {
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
        <AvatarImage src={user?.imageUrl ?? ""} alt={user?.fullName ?? ""} />
      </Avatar>

      <div className="grid flex-1 text-left text-sm leading-tight">
        <span className="truncate font-medium">{user?.fullName}</span>
        <span className="truncate text-xs text-muted-foreground">
          {user?.primaryEmailAddress?.emailAddress}
        </span>
      </div>
    </>
  );
}
