import { describe, expect, it, vi } from "vitest";
import { CLERK_PAGE_SIZE, listAllPages } from "./restore.js";

describe("listAllPages", () => {
  function pagedSource(total: number) {
    const items = Array.from({ length: total }, (_, index) => index);
    return vi.fn(({ limit, offset }: { limit: number; offset: number }) =>
      Promise.resolve({
        data: items.slice(offset, offset + limit),
        totalCount: total,
      }),
    );
  }

  it("follows offsets until every item is read", async () => {
    const fetchPage = pagedSource(CLERK_PAGE_SIZE * 2 + 1);

    const items = await listAllPages(fetchPage);

    expect(items).toHaveLength(CLERK_PAGE_SIZE * 2 + 1);
    expect(fetchPage.mock.calls.map(([page]) => page.offset)).toEqual([
      0,
      CLERK_PAGE_SIZE,
      CLERK_PAGE_SIZE * 2,
    ]);
  });

  it("makes one call when everything fits on a page", async () => {
    const fetchPage = pagedSource(3);

    expect(await listAllPages(fetchPage)).toEqual([0, 1, 2]);
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });

  it("stops on an empty page even if the total claims more", async () => {
    const fetchPage = vi.fn(() =>
      Promise.resolve({ data: [] as number[], totalCount: 5 }),
    );

    expect(await listAllPages(fetchPage)).toEqual([]);
    expect(fetchPage).toHaveBeenCalledTimes(1);
  });
});
