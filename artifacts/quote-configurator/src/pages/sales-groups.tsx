import { useEffect, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { fmtInt } from "@/lib/format";
import { cn } from "@/lib/utils";
import { getSalesGroupFilters, listSalesGroups, SALES_GROUPS_QUERY_KEY } from "@/lib/sales-groups-api";
import {
  downloadExcelFile,
  measureGridTextWidth,
  UNIFORM_GRID_CELL_CLASS,
  UNIFORM_GRID_ROW_CLASS,
  UniformColumnHeader,
  UniformGridPagination,
  UniformGridSearchBar,
  useDebouncedValue,
  useResizableColumns,
} from "@/components/uniform-grid";

const PAGE_SIZE = 50;
const COL_WIDTHS_STORAGE_KEY = "to-quote:sales-groups-col-widths:v1";

const COLUMNS = [
  { key: "salesgroup", label: "Sales Group" },
  { key: "salesgroupname", label: "Sales Group Name" },
  { key: "commissiongroup", label: "Commission Group" },
  { key: "commissiongroupname", label: "Commission Group Name" },
  { key: "discount", label: "Discount", align: "right" as const },
] as const;

const DROPDOWN_KEYS = new Set(["salesgroup", "commissiongroup", "commissiongroupname"]);

const DEFAULT_COL_WIDTHS: Record<string, number> = {
  salesgroup: 140,
  salesgroupname: 225,
  commissiongroup: 165,
  commissiongroupname: 290,
  discount: 130,
};

function formatDiscount(value: number): string {
  const formatted = Number.isInteger(value) ? String(value) : value.toFixed(2).replace(/\.?0+$/, "");
  return `${formatted}%`;
}

export default function SalesGroupsPage() {
  const [globalSearch, setGlobalSearch] = useState("");
  const [columnFilters, setColumnFilters] = useState<Record<string, string>>({});
  const [page, setPage] = useState(1);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const debouncedSearch = useDebouncedValue(globalSearch);
  const serializedFilters = JSON.stringify(
    Object.fromEntries(Object.entries(columnFilters).filter(([, value]) => value.trim())),
  );
  const debouncedFilters = useDebouncedValue(serializedFilters);
  const updateFilter = (column: string, value: string) =>
    setColumnFilters((current) => ({ ...current, [column]: value }));

  useEffect(() => setPage(1), [debouncedFilters, debouncedSearch]);

  const effectiveColumnFilters = debouncedFilters !== "{}"
    ? JSON.stringify(
        Object.fromEntries(
          Object.entries(JSON.parse(debouncedFilters) as Record<string, string>).map(([key, value]) => [
            key,
            DROPDOWN_KEYS.has(key) ? `=${value}` : value,
          ]),
        ),
      )
    : undefined;

  const queryParams = {
    page,
    pageSize: PAGE_SIZE,
    ...(debouncedSearch.trim() ? { search: debouncedSearch.trim() } : {}),
    ...(effectiveColumnFilters ? { columnFilters: effectiveColumnFilters } : {}),
  };

  const rowsQuery = useQuery({
    queryKey: [...SALES_GROUPS_QUERY_KEY, "list", queryParams],
    queryFn: () => listSalesGroups(queryParams),
    placeholderData: keepPreviousData,
  });

  const filterOptions = useQuery({
    queryKey: [...SALES_GROUPS_QUERY_KEY, "filters"],
    queryFn: getSalesGroupFilters,
    staleTime: 300_000,
  });

  const { effectiveWidths, totalTableWidth, hasCustomWidths, startResize, setColumnWidth, resetWidths } =
    useResizableColumns(COL_WIDTHS_STORAGE_KEY, DEFAULT_COL_WIDTHS);

  function autoFitColumn(key: string) {
    const items = rowsQuery.data?.items ?? [];
    const values: string[] = [key];
    for (const row of items) {
      if (key === "salesgroup") values.push(row.salesgroup);
      else if (key === "salesgroupname") values.push(row.salesgroupname);
      else if (key === "commissiongroup") values.push(row.commissiongroup);
      else if (key === "commissiongroupname") values.push(row.commissiongroupname);
      else if (key === "discount") values.push(formatDiscount(row.discount));
    }
    setColumnWidth(key, measureGridTextWidth(values, "400 13px Inter, system-ui, -apple-system, sans-serif", 36));
  }

  async function handleExportExcel() {
    setExporting(true);
    setExportError(null);
    try {
      const qs = new URLSearchParams();
      if (effectiveColumnFilters) qs.set("columnFilters", effectiveColumnFilters);
      if (debouncedSearch.trim()) qs.set("search", debouncedSearch.trim());
      const base = (import.meta.env.BASE_URL ?? "/").replace(/\/$/, "");
      await downloadExcelFile(
        `${base}/api/sales-groups/export${qs.toString() ? `?${qs.toString()}` : ""}`,
        "sales-group-commission-details.xlsx",
      );
    } catch {
      setExportError("Could not export Sales Group details to Excel. Please try again.");
    } finally {
      setExporting(false);
    }
  }

  const total = rowsQuery.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const anyFilter = serializedFilters !== "{}" || globalSearch.trim().length > 0;
  const clearAllFilters = () => {
    setGlobalSearch("");
    setColumnFilters({});
    setPage(1);
  };

  const countText = total
    ? `${fmtInt((page - 1) * PAGE_SIZE + 1)}–${fmtInt(Math.min(page * PAGE_SIZE, total))} of ${fmtInt(total)} records`
    : "0 records";

  const filterLists: Record<string, string[] | undefined> = {
    salesgroup: filterOptions.data?.salesGroups,
    commissiongroup: filterOptions.data?.commissionGroups,
    commissiongroupname: filterOptions.data?.commissionGroupNames,
  };

  return (
    <div className="flex h-[calc(100dvh-3rem)] md:h-[100dvh] max-h-[100dvh] w-full min-h-0 overflow-hidden">
      <div className="flex-1 min-w-0 flex flex-col min-h-0 overflow-hidden px-4 sm:px-6 py-5 sm:py-6">
        <header className="shrink-0 flex flex-wrap items-center gap-4">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight shrink-0">Sales Group</h1>
          <UniformGridSearchBar
            inline
            value={globalSearch}
            onChange={setGlobalSearch}
            placeholder="Search Sales Group"
            testId="input-search-sales-groups"
          />
        </header>

        {exportError && (
          <div role="alert" className="mt-3 shrink-0 rounded-sm border border-destructive/30 bg-destructive/5 px-3 py-1.5 text-xs text-destructive">
            {exportError}
          </div>
        )}
        {filterOptions.isError && (
          <div className="mt-2 shrink-0 rounded-sm border border-destructive/30 bg-destructive/5 px-3 py-1.5 text-xs text-destructive">
            Filter dropdown options unavailable. <button className="underline" onClick={() => filterOptions.refetch()}>Retry</button>
          </div>
        )}

        <div className="mt-4 flex-1 min-h-0 flex flex-col rounded-md border border-border bg-card overflow-hidden">
          <div className="flex-1 min-h-0 overflow-x-auto overflow-y-auto overscroll-contain">
            {rowsQuery.isError ? (
              <div className="p-12 text-center">
                <AlertTriangle className="h-6 w-6 mx-auto text-destructive mb-2" />
                <p className="font-semibold">Could not load Sales Group details</p>
                <button
                  data-testid="button-retry-sales-groups"
                  onClick={() => rowsQuery.refetch()}
                  className="mt-3 text-sm px-3 py-1.5 border border-border rounded-sm hover:bg-muted cursor-pointer"
                >
                  Retry
                </button>
              </div>
            ) : (
              <table
                style={{ width: hasCustomWidths ? `${totalTableWidth}px` : "100%", minWidth: "100%" }}
                className={cn(
                  "border-separate border-spacing-0 table-fixed text-left text-sm transition-opacity",
                  rowsQuery.isPlaceholderData && "opacity-60",
                )}
              >
                <colgroup>
                  {COLUMNS.map((c) => (
                    <col key={c.key} style={{ width: `${effectiveWidths[c.key]}px` }} />
                  ))}
                </colgroup>
                <thead className="sticky top-0 z-10 bg-card">
                  <tr>
                    {COLUMNS.map((c) => (
                      <UniformColumnHeader
                        key={c.key}
                        columnKey={c.key}
                        label={c.label}
                        align={"align" in c ? c.align : "left"}
                        value={columnFilters[c.key] ?? ""}
                        onChange={(v) => updateFilter(c.key, v)}
                        options={DROPDOWN_KEYS.has(c.key) ? (filterLists[c.key] ?? []) : undefined}
                        disabled={DROPDOWN_KEYS.has(c.key) && filterOptions.isLoading}
                        placeholder={c.key === "discount" ? "e.g. >0, 10" : "Filter..."}
                        onStartResize={startResize}
                        onAutoFit={autoFitColumn}
                      />
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {rowsQuery.isLoading ? (
                    Array.from({ length: 12 }).map((_, i) => (
                      <tr key={i} className={UNIFORM_GRID_ROW_CLASS}>
                        {COLUMNS.map((c) => (
                          <td key={c.key} className={UNIFORM_GRID_CELL_CLASS}>
                            <Skeleton className="h-4 w-3/4" />
                          </td>
                        ))}
                      </tr>
                    ))
                  ) : rowsQuery.data && rowsQuery.data.items.length > 0 ? (
                    rowsQuery.data.items.map((row, idx) => (
                      <tr
                        key={`${row.salesgroup}-${row.commissiongroup}-${idx}`}
                        data-testid={`row-sales-group-${row.salesgroup}-${row.commissiongroup}`}
                        className={cn(UNIFORM_GRID_ROW_CLASS, "hover:bg-muted/35")}
                      >
                        <td className={cn(UNIFORM_GRID_CELL_CLASS, "font-mono font-semibold text-foreground")}>
                          {row.salesgroup || "—"}
                        </td>
                        <td className={UNIFORM_GRID_CELL_CLASS}>
                          {row.salesgroupname || <span className="text-muted-foreground">—</span>}
                        </td>
                        <td className={cn(UNIFORM_GRID_CELL_CLASS, "font-mono text-foreground")}>
                          {row.commissiongroup || "—"}
                        </td>
                        <td className={UNIFORM_GRID_CELL_CLASS}>
                          {row.commissiongroupname || <span className="text-muted-foreground">—</span>}
                        </td>
                        <td className={cn(UNIFORM_GRID_CELL_CLASS, "text-right font-mono tabular-nums")}>
                          {formatDiscount(row.discount)}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={COLUMNS.length} className="px-4 py-12 text-center text-sm text-muted-foreground">
                        {anyFilter ? (
                          <span>
                            No matching Sales Group records.{" "}
                            <button type="button" onClick={clearAllFilters} className="underline text-foreground cursor-pointer">
                              Clear filters
                            </button>
                          </span>
                        ) : (
                          "No Sales Group records available."
                        )}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            )}
          </div>

          <UniformGridPagination
            page={page}
            pages={pages}
            onPrev={() => setPage((p) => Math.max(1, p - 1))}
            onNext={() => setPage((p) => Math.min(pages, p + 1))}
            toolbarTestId="sales-groups-results-toolbar"
            countText={countText}
            isFetching={rowsQuery.isFetching}
            hasFilters={anyFilter}
            onClearFilters={clearAllFilters}
            hasCustomWidths={hasCustomWidths}
            onResetWidths={resetWidths}
            exporting={exporting}
            exportDisabled={rowsQuery.isLoading || total === 0}
            onExportExcel={() => void handleExportExcel()}
            exportTestId="button-export-sales-groups-excel"
          />
        </div>
      </div>
    </div>
  );
}
