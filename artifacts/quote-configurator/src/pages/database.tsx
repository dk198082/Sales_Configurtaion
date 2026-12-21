import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { keepPreviousData } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import {
  getGetCatalogFiltersQueryKey,
  getListPartsQueryKey,
  useGetCatalogFilters,
  useListParts,
  type ListPartsParams,
} from "@workspace/api-client-react";
import { Skeleton } from "@/components/ui/skeleton";
import { PriceCell } from "@/components/price";
import { fmtInt } from "@/lib/format";
import { useVisibleRegions } from "@/hooks/use-visible-regions";
import { cn } from "@/lib/utils";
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
const COL_WIDTHS_STORAGE_KEY = "to-quote:database-col-widths:v1";

const TEXT_COLUMNS = [
  { key: "itemNumber", label: "Item Number" },
  { key: "description", label: "Description" },
  { key: "salesClassification1", label: "Sales Classification 1" },
  { key: "salesClassification2", label: "Sales Classification 2" },
  { key: "salesClassification3", label: "Sales Classification 3" },
  { key: "itemCategory", label: "Item Category" },
] as const;

const DROPDOWN_KEYS = new Set([
  "salesClassification1",
  "salesClassification2",
  "salesClassification3",
  "itemCategory",
]);

const DEFAULT_COL_WIDTHS: Record<string, number> = {
  itemNumber: 135,
  description: 290,
  salesClassification1: 155,
  salesClassification2: 155,
  salesClassification3: 155,
  itemCategory: 145,
  unitedStates: 140,
  southAmerica: 140,
  europeAsia: 140,
  china: 130,
  locationCount: 120,
};

export default function DatabasePage() {
  const visibleRegions = useVisibleRegions();
  const [, navigate] = useLocation();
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

  const query: ListPartsParams = {
    page,
    pageSize: PAGE_SIZE,
    ...(debouncedSearch.trim() ? { search: debouncedSearch.trim() } : {}),
    ...(effectiveColumnFilters ? { columnFilters: effectiveColumnFilters } : {}),
  };

  const parts = useListParts(query, {
    query: { queryKey: getListPartsQueryKey(query), placeholderData: keepPreviousData },
  });
  const filterOptions = useGetCatalogFilters({
    query: { queryKey: getGetCatalogFiltersQueryKey(), staleTime: 300_000 },
  });

  const { effectiveWidths, totalTableWidth, hasCustomWidths, startResize, setColumnWidth, resetWidths } =
    useResizableColumns(COL_WIDTHS_STORAGE_KEY, DEFAULT_COL_WIDTHS);

  function autoFitColumn(key: string) {
    const items = parts.data?.items ?? [];
    const values: string[] = [key];
    for (const p of items) {
      if (key === "itemNumber") values.push(p.itemNumber);
      else if (key === "description") values.push(p.description ?? "");
      else if (key === "salesClassification1") values.push(p.salesClassification1 ?? "");
      else if (key === "salesClassification2") values.push(p.salesClassification2 ?? "");
      else if (key === "salesClassification3") values.push(p.salesClassification3 ?? "");
      else if (key === "itemCategory") values.push(p.itemCategory ?? "");
      else if (key === "locationCount") values.push(String(p.locationCount));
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
        `${base}/api/parts/export${qs.toString() ? `?${qs.toString()}` : ""}`,
        "product-database-export.xlsx",
      );
    } catch {
      setExportError("Could not export parts to Excel. Please try again.");
    } finally {
      setExporting(false);
    }
  }

  const total = parts.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const anyFilter = serializedFilters !== "{}" || globalSearch.trim().length > 0;
  const clearAllFilters = () => {
    setGlobalSearch("");
    setColumnFilters({});
    setPage(1);
  };

  const countText = total
    ? `${fmtInt((page - 1) * PAGE_SIZE + 1)}–${fmtInt(Math.min(page * PAGE_SIZE, total))} of ${fmtInt(total)} parts`
    : "0 parts";

  const filterLists: Record<string, string[] | undefined> = {
    salesClassification1: filterOptions.data?.classifications,
    salesClassification2: filterOptions.data?.classifications2,
    salesClassification3: filterOptions.data?.classifications3,
    itemCategory: filterOptions.data?.categories,
  };

  return (
    <div className="flex h-[calc(100dvh-3rem)] md:h-[100dvh] max-h-[100dvh] w-full min-h-0 overflow-hidden">
      <div className="flex-1 min-w-0 flex flex-col min-h-0 overflow-hidden px-4 sm:px-6 py-5 sm:py-6">
        <header className="shrink-0 flex flex-wrap items-center gap-4">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight shrink-0">Product Database</h1>
          <UniformGridSearchBar
            inline
            value={globalSearch}
            onChange={setGlobalSearch}
            placeholder="Search Product Database"
            testId="input-search-parts"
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
          <div className="flex-1 min-h-0 overflow-x-auto overflow-y-scroll">
            {parts.isError ? (
              <div className="p-12 text-center">
                <AlertTriangle className="h-6 w-6 mx-auto text-destructive mb-2" />
                <p className="font-semibold">Could not load parts</p>
                <button
                  data-testid="button-retry-list"
                  onClick={() => parts.refetch()}
                  className="mt-3 text-sm px-3 py-1.5 border border-border rounded-sm hover:bg-muted cursor-pointer"
                >
                  Retry
                </button>
              </div>
            ) : (
              <table
                style={{ width: `${totalTableWidth}px` }}
                className={cn(
                  "border-separate border-spacing-0 table-fixed text-left text-sm transition-opacity",
                  parts.isPlaceholderData && "opacity-60",
                )}
              >
                <colgroup>
                  {TEXT_COLUMNS.map((c) => (
                    <col key={c.key} style={{ width: `${effectiveWidths[c.key]}px` }} />
                  ))}
                  {visibleRegions.map((r) => (
                    <col key={r.key} style={{ width: `${effectiveWidths[r.key]}px` }} />
                  ))}
                  <col style={{ width: `${effectiveWidths.locationCount}px` }} />
                </colgroup>
                <thead className="sticky top-0 z-10 bg-card">
                  <tr>
                    {TEXT_COLUMNS.map((c) => (
                      <UniformColumnHeader
                        key={c.key}
                        columnKey={c.key}
                        label={c.label}
                        value={columnFilters[c.key] ?? ""}
                        onChange={(v) => updateFilter(c.key, v)}
                        options={DROPDOWN_KEYS.has(c.key) ? (filterLists[c.key] ?? []) : undefined}
                        disabled={DROPDOWN_KEYS.has(c.key) && filterOptions.isLoading}
                        onStartResize={startResize}
                        onAutoFit={autoFitColumn}
                      />
                    ))}
                    {visibleRegions.map((r) => (
                      <UniformColumnHeader
                        key={r.key}
                        columnKey={r.key}
                        label={r.label}
                        align="right"
                        value={columnFilters[r.key] ?? ""}
                        onChange={(v) => updateFilter(r.key, v)}
                        placeholder="Amount or status…"
                        title="Enter an amount, comparison (e.g. >=1000), currency, no price, or per config"
                        onStartResize={startResize}
                        onAutoFit={autoFitColumn}
                      />
                    ))}
                    <UniformColumnHeader
                      columnKey="locationCount"
                      label="Locations"
                      align="right"
                      value={columnFilters.locationCount ?? ""}
                      onChange={(v) => updateFilter("locationCount", v)}
                      placeholder="e.g. 0, >0…"
                      title="Enter a count or comparison (e.g. 0, >0, >=2)"
                      onStartResize={startResize}
                      onAutoFit={autoFitColumn}
                    />
                  </tr>
                </thead>
                <tbody>
                  {parts.isLoading
                    ? Array.from({ length: 14 }).map((_, i) => (
                        <tr key={i} className="h-12">
                          {Array.from({ length: TEXT_COLUMNS.length + visibleRegions.length + 1 }).map((__, j) => (
                            <td key={j} className={cn(UNIFORM_GRID_CELL_CLASS, j === 0 && "pl-4")}>
                              <Skeleton className="h-4" style={{ width: `${40 + ((i * 37 + j * 13) % 45)}%` }} />
                            </td>
                          ))}
                        </tr>
                      ))
                    : parts.data?.items.map((p) => {
                        const href = `/parts/${encodeURIComponent(p.itemNumber)}`;
                        return (
                          <tr
                            key={p.itemNumber}
                            data-testid={`row-part-${p.itemNumber}`}
                            onClick={() => navigate(href)}
                            className={cn(UNIFORM_GRID_ROW_CLASS, "cursor-pointer")}
                          >
                            <td className={cn(UNIFORM_GRID_CELL_CLASS, "pl-4 font-mono font-semibold truncate")}>
                              <Link
                                href={href}
                                data-testid={`link-part-${p.itemNumber}`}
                                onClick={(e) => e.stopPropagation()}
                                className="text-foreground hover:text-primary hover:underline"
                              >
                                {p.itemNumber}
                              </Link>
                            </td>
                            <td className={UNIFORM_GRID_CELL_CLASS}>
                              <div className="truncate font-medium text-foreground" title={p.description ?? undefined}>
                                {p.description ?? "—"}
                              </div>
                              {p.configurationCount > 0 && (
                                <div className="mt-0.5 text-[11px] leading-tight font-mono text-muted-foreground">
                                  {p.configurationCount} {p.configurationCount === 1 ? "config" : "configs"}
                                </div>
                              )}
                            </td>
                            <td className={cn(UNIFORM_GRID_CELL_CLASS, "text-muted-foreground truncate")}>
                              {p.salesClassification1 ?? "—"}
                            </td>
                            <td className={cn(UNIFORM_GRID_CELL_CLASS, "text-muted-foreground truncate")}>
                              {p.salesClassification2 ?? "—"}
                            </td>
                            <td className={cn(UNIFORM_GRID_CELL_CLASS, "text-muted-foreground truncate")}>
                              {p.salesClassification3 ?? "—"}
                            </td>
                            <td className={cn(UNIFORM_GRID_CELL_CLASS, "text-muted-foreground truncate")}>
                              {p.itemCategory ?? "—"}
                            </td>
                            {visibleRegions.map((r) => (
                              <td key={r.key} className={cn(UNIFORM_GRID_CELL_CLASS, "text-right font-mono tabular-nums")}>
                                {p.varyingPriceRegions.includes(r.key) ? (
                                  <span className="font-mono text-[11px] uppercase tracking-wide text-muted-foreground">Per config</span>
                                ) : (
                                  <PriceCell prices={p.gridPrices} region={r.key} />
                                )}
                              </td>
                            ))}
                            <td className={cn(UNIFORM_GRID_CELL_CLASS, "text-right font-mono tabular-nums text-muted-foreground")}>
                              {p.locationCount}
                            </td>
                          </tr>
                        );
                      })}
                </tbody>
              </table>
            )}

            {!parts.isLoading && !parts.isError && parts.data?.items.length === 0 && (
              <div data-testid="empty-parts" className="p-16 text-center">
                <p className="font-semibold">No parts match these filters</p>
                {anyFilter && (
                  <button
                    onClick={clearAllFilters}
                    className="mt-3 text-sm text-accent hover:underline cursor-pointer"
                  >
                    Clear all filters
                  </button>
                )}
              </div>
            )}
          </div>

          <UniformGridPagination
            page={page}
            pages={pages}
            onPrev={() => setPage((p) => Math.max(1, p - 1))}
            onNext={() => setPage((p) => Math.min(pages, p + 1))}
            toolbarTestId="database-results-toolbar"
            countText={countText}
            isFetching={parts.isFetching}
            hasFilters={anyFilter}
            onClearFilters={clearAllFilters}
            hasCustomWidths={hasCustomWidths}
            onResetWidths={resetWidths}
            exporting={exporting}
            exportDisabled={parts.isLoading || total === 0}
            onExportExcel={() => void handleExportExcel()}
            exportTestId="button-export-excel"
          />
        </div>
      </div>
    </div>
  );
}
