"use client";

import { SORT_ORDER } from "@haccp/shared";
import {
  flexRender,
  useTable,
  type ColumnFiltersState,
  type ColumnVisibilityState,
  type OnChangeFn,
  type RowData,
  type RowSelectionState,
  type SortDirection,
  type SortingState,
} from "@tanstack/react-table";
import { useTranslations } from "next-intl";
import * as React from "react";
import { withColumnFilter } from "@/components/ui/data-table/client-filters";
import { DataTableCardList } from "@/components/ui/data-table/data-table-card-list";
import type { MobileListVariant } from "@/components/ui/data-table/data-table-mobile-list";
import type { RowAction } from "@/components/ui/data-table/row-action";
import { DataTableColumnHideButton } from "@/components/ui/data-table/data-table-column-hide-button";
import {
  DataTableFilterBar,
  type DataTableFilterDefinition,
} from "@/components/ui/data-table/data-table-filter";
import { DataTablePagination } from "@/components/ui/data-table/data-table-pagination";
import { DataTableSearch } from "@/components/ui/data-table/data-table-search";
import { createSelectColumn } from "@/components/ui/data-table/data-table-select-column";
import { DataTableViewOptions } from "@/components/ui/data-table/data-table-view-options";
import { resolveGridTableMode } from "@/components/ui/data-table/server-grid/grid-mode";
import { countPagedRows } from "@/components/ui/data-table/server-grid/grid-pagination";
import type { DataTableServerConfig } from "@/components/ui/data-table/server-grid/types";
import { useSearchCommitter } from "@/components/ui/data-table/server-grid/use-search-committer";
import {
  dataTableFeatures,
  type DataTableColumnDef,
  type DataTableInstance,
  type DataTableRow,
} from "@/components/ui/data-table/table-features";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { useIsMobile } from "@/hooks/use-mobile";

interface DataTableProps<TData extends RowData> {
  columns: DataTableColumnDef<TData>[];
  data: TData[];
  onRowClick?: (row: DataTableRow<TData>) => void;
  /** Extra classes for one desktop row, e.g. to highlight the row just saved. */
  getRowClassName?: (row: DataTableRow<TData>) => string | undefined;
  /**
   * Starts a labelled group row whenever the key changes between consecutive rows, so
   * rows arriving in group order (e.g. by day) read under one heading each. Desktop only.
   */
  getRowGroup?: (row: DataTableRow<TData>) => DataTableRowGroup | null;
  /** A row shown under another one; the server does not page it, so the footer does not count it. */
  isNestedRow?: (row: DataTableRow<TData>) => boolean;
  renderMobileRow?: (row: DataTableRow<TData>) => React.ReactNode;
  getRowActions?: (row: DataTableRow<TData>) => RowAction[];
  getRowLabel?: (row: DataTableRow<TData>) => string;
  mobileVariant?: MobileListVariant;
  emptyMessage?: string;
  emptyDescription?: string;
  emptyAction?: React.ReactNode;
  noResultsMessage?: string;
  className?: string;
  classNameWrapper?: string;
  truncateCellValue?: boolean;
  Toolbar?: ({ table }: { table: DataTableInstance<TData> }) => React.ReactNode;
  toolbar?: React.ReactNode;
  toolbarStart?: React.ReactNode;
  enableSearch?: boolean;
  searchColumn?: string;
  searchPlaceholder?: string;
  enablePagination?: boolean;
  pageSize?: number;
  pageSizeOptions?: readonly number[];
  enableColumnVisibility?: boolean;
  enableRowSelection?: boolean;
  showSelectionCount?: boolean;
  getRowId?: (originalRow: TData, index: number) => string;
  columnVisibility?: ColumnVisibilityState;
  onColumnVisibilityChange?: OnChangeFn<ColumnVisibilityState>;
  rowSelection?: RowSelectionState;
  onRowSelectionChange?: OnChangeFn<RowSelectionState>;
  initialSorting?: SortingState;
  filters?: DataTableFilterDefinition[];
  server?: DataTableServerConfig;
}

export type DataTableRowGroup = {
  key: string;
  label: React.ReactNode;
  meta?: React.ReactNode;
};

/** The sort button is named by its column alone, so the header cell carries the direction. */
function ariaSort(sorted: false | SortDirection) {
  if (!sorted) return undefined;
  return sorted === SORT_ORDER.ASC ? "ascending" : "descending";
}

const TABLE_DEFAULT_COLUMN = {
  filterFn: "includesString" as const,
};

export function DataTable<TData extends RowData>({
  columns,
  data,
  onRowClick,
  renderMobileRow,
  getRowClassName,
  getRowGroup,
  isNestedRow,
  getRowActions,
  getRowLabel,
  mobileVariant,
  emptyMessage = "No results.",
  emptyDescription,
  emptyAction,
  noResultsMessage = "No results found.",
  className,
  classNameWrapper,
  truncateCellValue = true,
  Toolbar,
  toolbar,
  toolbarStart,
  enableSearch = false,
  searchColumn,
  searchPlaceholder,
  enablePagination = true,
  pageSize = 50,
  pageSizeOptions,
  enableColumnVisibility = false,
  enableRowSelection = false,
  showSelectionCount,
  getRowId,
  columnVisibility: columnVisibilityProp,
  onColumnVisibilityChange,
  rowSelection: rowSelectionProp,
  onRowSelectionChange,
  initialSorting,
  filters,
  server,
}: DataTableProps<TData>) {
  const t = useTranslations("DataTable.selection");
  const isMobile = useIsMobile();
  const useCardList = isMobile && Boolean(renderMobileRow);
  const tableMode = resolveGridTableMode(server);
  const [sorting, setSorting] = React.useState<SortingState>(
    initialSorting ?? [],
  );
  const [columnFilters, setColumnFilters] = React.useState<ColumnFiltersState>(
    [],
  );
  const [internalColumnVisibility, setInternalColumnVisibility] =
    React.useState<ColumnVisibilityState>({});
  const [internalRowSelection, setInternalRowSelection] =
    React.useState<RowSelectionState>({});

  const columnVisibility = columnVisibilityProp ?? internalColumnVisibility;
  const setColumnVisibility =
    onColumnVisibilityChange ?? setInternalColumnVisibility;
  const rowSelection =
    server?.rowSelection ?? rowSelectionProp ?? internalRowSelection;
  const setRowSelection =
    server?.onRowSelectionChange ??
    onRowSelectionChange ??
    setInternalRowSelection;

  // Ref so extending a shift-click range never rebuilds the memoised column list.
  const rangeAnchorRef = React.useRef<string | null>(null);

  const hasSelectColumn = columns.some((column) => column.id === "select");
  const tableColumns = React.useMemo(() => {
    if (!enableRowSelection || hasSelectColumn) {
      return columns;
    }

    return [
      // eslint-disable-next-line react-hooks/refs -- only read when a checkbox is clicked
      createSelectColumn<TData>({
        labels: { selectAll: t("selectAll"), selectRow: t("selectRow") },
        anchorRef: rangeAnchorRef,
      }),
      ...columns,
    ];
  }, [columns, enableRowSelection, hasSelectColumn, t]);

  const table = useTable({
    features: dataTableFeatures,
    data,
    columns: tableColumns,
    getRowId,
    initialState: {
      pagination: {
        pageIndex: 0,
        pageSize: enablePagination ? pageSize : data.length,
      },
    },
    state: {
      ...(server
        ? { pagination: server.pagination }
        : enablePagination
          ? {}
          : { pagination: { pageIndex: 0, pageSize: data.length } }),
      sorting: server ? server.sorting : sorting,
      columnFilters,
      columnVisibility,
      rowSelection,
    },
    enableRowSelection,
    manualPagination: tableMode.manualPagination,
    manualSorting: tableMode.manualSorting,
    manualFiltering: tableMode.manualFiltering,
    rowCount: tableMode.rowCount,
    // Omitted entirely in client mode: an explicit `undefined` here would still
    // override TanStack's own internal pagination-state updater (options are
    // merged with a plain spread), turning nextPage()/setPageIndex() into no-ops.
    ...(server ? { onPaginationChange: server.onPaginationChange } : {}),
    onSortingChange: server ? server.onSortingChange : setSorting,
    onColumnFiltersChange: setColumnFilters,
    onColumnVisibilityChange: setColumnVisibility,
    onRowSelectionChange: setRowSelection,
    defaultColumn: TABLE_DEFAULT_COLUMN,
  });

  const [clientSearch, setClientSearch] = React.useState("");
  const pushClientSearch = useSearchCommitter(
    // Must not depend on `table`: it changes every render, which would cancel the pending search.
    React.useCallback(
      (value: string) => {
        if (searchColumn) {
          setColumnFilters((current) =>
            withColumnFilter(current, searchColumn, value),
          );
        }
      },
      [searchColumn],
    ),
  );

  const handleClientSearch = React.useCallback(
    (value: string) => {
      setClientSearch(value);
      pushClientSearch(value);
    },
    [pushClientSearch],
  );

  const searchValue = server ? server.search : clientSearch;
  const onSearchChange = server ? server.onSearchChange : handleClientSearch;

  const filterDefinitions = React.useMemo(() => filters ?? [], [filters]);
  const clientFilterValues = React.useMemo(() => {
    if (server) {
      return server.filters;
    }

    return Object.fromEntries(
      filterDefinitions.map((definition) => [
        definition.key,
        (columnFilters.find((filter) => filter.id === definition.key)?.value as
          string[] | undefined) ?? [],
      ]),
    );
  }, [server, filterDefinitions, columnFilters]);

  const handleFilterChange = React.useCallback(
    (key: string, values: string[]) => {
      if (server) {
        server.onFilterChange(key, values);
        return;
      }

      setColumnFilters((current) => withColumnFilter(current, key, values));
    },
    [server],
  );

  const handleClearFilters = React.useCallback(() => {
    if (server) {
      server.onClearFilters();
      return;
    }

    setColumnFilters((current) =>
      filterDefinitions.reduce(
        (filters, definition) =>
          withColumnFilter(filters, definition.key, undefined),
        current,
      ),
    );
  }, [server, filterDefinitions]);

  const visibleRows = table.getRowModel().rows;
  const isFiltered = server ? server.hasActiveQuery : columnFilters.length > 0;
  const displayEmptyMessage = isFiltered ? noResultsMessage : emptyMessage;
  const showColumnVisibility = enableColumnVisibility && !useCardList;
  const showFilters = filterDefinitions.length > 0;
  const showInlineToolbar = Boolean(Toolbar) || Boolean(toolbar);
  const showToolbar =
    Boolean(toolbarStart) ||
    enableSearch ||
    showFilters ||
    (showInlineToolbar && !useCardList) ||
    Boolean(Toolbar) ||
    showColumnVisibility;
  const shouldShowSelectionCount = showSelectionCount ?? enableRowSelection;
  const isBusy = Boolean(server?.isFetching && server.isPlaceholderData);

  return (
    <div
      className={cn("flex min-h-0 flex-1 flex-col gap-3", classNameWrapper)}
      data-busy={isBusy ? "true" : undefined}
      aria-busy={isBusy}
    >
      {showToolbar ? (
        <div className="shrink-0">
          <div
            className={cn(
              "flex flex-col gap-2",
              !useCardList &&
                "sm:flex-row sm:flex-wrap sm:items-center sm:justify-between",
            )}
          >
            <div
              className={cn(
                "flex w-full flex-col gap-2",
                !useCardList &&
                  "sm:w-auto sm:flex-row sm:flex-wrap sm:items-center",
              )}
            >
              {toolbarStart}
              {enableSearch && (server || searchColumn) ? (
                <DataTableSearch
                  value={searchValue}
                  onValueChange={onSearchChange}
                  placeholder={searchPlaceholder ?? ""}
                />
              ) : null}
              {showFilters ? (
                <DataTableFilterBar
                  definitions={filterDefinitions}
                  values={clientFilterValues}
                  onChange={handleFilterChange}
                  onClearAll={handleClearFilters}
                />
              ) : null}
              {showColumnVisibility ? (
                <DataTableViewOptions table={table} />
              ) : null}
            </div>
            {Toolbar ? (
              <Toolbar table={table} />
            ) : toolbar && !useCardList ? (
              <div>{toolbar}</div>
            ) : null}
          </div>
        </div>
      ) : null}

      {useCardList && renderMobileRow ? (
        <DataTableCardList
          table={table}
          renderMobileRow={renderMobileRow}
          getRowActions={getRowActions}
          getRowLabel={getRowLabel}
          variant={mobileVariant}
          onRowClick={onRowClick}
          emptyMessage={displayEmptyMessage}
          emptyDescription={isFiltered ? undefined : emptyDescription}
          emptyAction={isFiltered ? undefined : emptyAction}
          className={cn(isBusy && "opacity-60 transition-opacity", className)}
        />
      ) : (
        <div
          className={cn(
            "min-h-0 overflow-auto rounded-md bg-card shadow-xs ring-1 ring-foreground/10",
            // Drawn on the server, which can't tell a phone: there the cards come instead.
            renderMobileRow && "max-md:hidden",
            isBusy && "opacity-60 transition-opacity",
            className,
          )}
        >
          <Table className="[&_[data-slot=table-head]]:min-h-7 [&_[data-slot=table-head]]:px-1 [&_[data-slot=table-head]]:pt-1 [&_[data-slot=table-head]]:pb-1 [&_[data-slot=table-head]]:text-xs [&_[data-slot=table-cell]]:px-1 [&_[data-slot=table-cell]]:py-0.5 [&_[data-slot=table-cell]]:text-xs md:[&_[data-slot=table-head]]:min-h-10 md:[&_[data-slot=table-head]]:px-4 md:[&_[data-slot=table-head]]:pt-2 md:[&_[data-slot=table-head]]:pb-2 md:[&_[data-slot=table-head]]:text-sm md:[&_[data-slot=table-cell]]:px-4 md:[&_[data-slot=table-cell]]:py-2 md:[&_[data-slot=table-cell]]:text-sm">
            <TableHeader>
              {table.getHeaderGroups().map((headerGroup) => (
                <TableRow key={headerGroup.id}>
                  {headerGroup.headers.map((header) => (
                    <TableHead
                      key={header.id}
                      aria-sort={ariaSort(header.column.getIsSorted())}
                      className={cn(
                        header.column.id === "select" ||
                          header.column.id === "expand" ||
                          header.column.id === "actions"
                          ? "w-10"
                          : "",
                        header.column.id === "select" && "text-center",
                        header.column.columnDef.meta?.className,
                        "group sticky top-0 z-40 bg-card",
                        header.column.columnDef.meta?.sticky && "left-0 z-50",
                        header.column.columnDef.meta?.hidden && "hidden",
                      )}
                    >
                      {header.isPlaceholder ? null : (
                        <div className="inline-flex w-fit max-w-full items-center gap-0.5 align-middle">
                          {flexRender(
                            header.column.columnDef.header,
                            header.getContext(),
                          )}
                          {showColumnVisibility ? (
                            <DataTableColumnHideButton column={header.column} />
                          ) : null}
                        </div>
                      )}
                    </TableHead>
                  ))}
                </TableRow>
              ))}
            </TableHeader>
            <TableBody>
              {visibleRows.length ? (
                visibleRows.map((row, index) => {
                  const isRowClickable = Boolean(onRowClick);
                  const group = getRowGroup?.(row) ?? null;
                  const previousGroup =
                    index > 0 ? getRowGroup?.(visibleRows[index - 1]) : null;
                  const startsGroup =
                    group !== null && group.key !== previousGroup?.key;

                  return (
                    <React.Fragment key={row.id}>
                      {startsGroup ? (
                        <TableRow
                          data-slot="table-group-row"
                          className="bg-muted/50 hover:bg-muted/50"
                        >
                          <TableCell colSpan={row.getVisibleCells().length}>
                            <div className="flex items-center justify-between gap-4">
                              <span className="font-medium">{group.label}</span>
                              {group.meta ? (
                                <span className="text-xs text-muted-foreground">
                                  {group.meta}
                                </span>
                              ) : null}
                            </div>
                          </TableCell>
                        </TableRow>
                      ) : null}
                      <TableRow
                        data-row-key={row.id}
                        data-state={
                          row.getIsSelected() ? "selected" : undefined
                        }
                        className={cn(
                          "group h-8 md:h-auto",
                          isRowClickable && "cursor-pointer",
                          getRowClassName?.(row),
                        )}
                        tabIndex={isRowClickable ? 0 : undefined}
                        onKeyDown={(event) => {
                          if (!onRowClick) return;
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            onRowClick(row);
                          }
                        }}
                        onClick={(event) => {
                          if (!onRowClick) return;
                          const target = event.target as HTMLElement;
                          if (
                            target.closest("button") ||
                            target.closest('[role="checkbox"]') ||
                            target.closest('[data-slot="dropdown-menu"]')
                          ) {
                            return;
                          }
                          onRowClick(row);
                        }}
                      >
                        {row.getVisibleCells().map((cell) => (
                          <TableCell
                            key={cell.id}
                            className={cn(
                              truncateCellValue
                                ? "max-w-[300px] truncate"
                                : "whitespace-pre-wrap",
                              cell.column.columnDef.meta?.sticky &&
                                "left-0 z-20",
                              cell.column.columnDef.meta?.className,
                              cell.column.columnDef.meta?.hidden && "hidden",
                            )}
                            title={
                              typeof cell.getContext().getValue() === "string"
                                ? (cell.getContext().getValue() as string)
                                : ""
                            }
                          >
                            {flexRender(
                              cell.column.columnDef.cell,
                              cell.getContext(),
                            )}
                          </TableCell>
                        ))}
                      </TableRow>
                    </React.Fragment>
                  );
                })
              ) : (
                <TableRow>
                  <TableCell
                    colSpan={tableColumns.length}
                    className="h-24 text-center"
                  >
                    {displayEmptyMessage}
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </div>
      )}

      {enablePagination ? (
        <div
          className={cn(
            "shrink-0",
            renderMobileRow && !useCardList && "max-md:hidden",
          )}
        >
          <DataTablePagination
            table={table}
            pageSizeOptions={pageSizeOptions}
            showSelectionCount={shouldShowSelectionCount}
            canNavigateForward={!server?.isPlaceholderData}
            pageRowsCount={countPagedRows(visibleRows, isNestedRow)}
          />
        </div>
      ) : null}
    </div>
  );
}
