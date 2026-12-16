import { PageContainer } from "@/components/layout/page-container";
import { Skeleton } from "@/components/ui/skeleton";

// Mirrors TargetsManager's layout and breakpoints so the page doesn't jump when it loads.
const NAME_WIDTHS = [
  "w-64",
  "w-72",
  "w-56",
  "w-40",
  "w-60",
  "w-64",
  "w-52",
  "w-44",
];

export default function TargetsLoading() {
  return (
    <PageContainer width="content" className="md:pt-10">
      <div className="@container/page flex flex-col gap-6">
        <div className="flex items-end justify-between gap-4 max-md:hidden">
          <div className="flex flex-col gap-1.5">
            <Skeleton className="h-8 w-56" />
            <Skeleton className="hidden h-4 w-80 @4xl/page:block" />
          </div>
          <div className="flex items-center gap-2">
            <Skeleton className="hidden h-(--control-h) w-[250px] @2xl/page:block" />
            <Skeleton className="h-9 w-9 @xl/page:w-20" />
          </div>
        </div>

        <div className="flex flex-col gap-3">
          <Skeleton className="h-(--control-h) w-full @2xl/page:hidden" />
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Skeleton className="h-8 w-12 rounded-full" />
              <Skeleton className="h-8 w-24 rounded-full" />
              <Skeleton className="h-8 w-16 rounded-full" />
            </div>
            <Skeleton className="size-9" />
          </div>

          <ul aria-hidden className="md:@xl/page:ps-2">
            {NAME_WIDTHS.map((width, index) => (
              <li
                key={index}
                className="flex min-h-16 items-center gap-2 px-2 not-first:border-t md:min-h-15"
              >
                <span className="hidden size-6 shrink-0 md:block" />
                <Skeleton className="size-9 shrink-0 rounded-lg md:size-8" />
                <div className="ms-1 flex min-w-0 flex-1 flex-col gap-1.5">
                  <Skeleton className={`h-4 max-w-full ${width}`} />
                  <Skeleton className="h-3 w-40 max-w-full" />
                </div>
                <Skeleton className="hidden h-4 w-16 lg:me-16 lg:block" />
                <Skeleton className="size-8 shrink-0" />
              </li>
            ))}
          </ul>
        </div>
      </div>
    </PageContainer>
  );
}
