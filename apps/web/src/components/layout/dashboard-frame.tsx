import { Skeleton } from "@/components/ui/skeleton";

/** Sent before we know who asks, so it holds nothing personal. Sized like the real shell. */
export function DashboardFrame() {
  return (
    <div
      className="flex h-dvh w-full flex-1 overflow-hidden md:bg-sidebar"
      data-testid="dashboard-frame"
      aria-busy="true"
    >
      <div className="hidden w-64 shrink-0 flex-col gap-6 p-4 md:flex">
        <div className="flex h-12 items-center gap-2">
          <Skeleton className="size-8 rounded-lg" />
          <Skeleton className="h-4 w-28" />
        </div>
        <div className="flex flex-col gap-4">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-4 w-28" />
        </div>
      </div>
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden bg-background md:m-2 md:ml-0 md:rounded-xl md:shadow-sm md:ring-1 md:ring-border">
        <div className="h-[calc(3.5rem+1px)] shrink-0 border-b md:hidden" />
        <div className="flex flex-col gap-6 px-4 pt-4 sm:px-6 md:pt-6">
          <Skeleton className="h-9 w-48" />
          <Skeleton className="h-40 w-full rounded-xl" />
          <Skeleton className="h-56 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}
