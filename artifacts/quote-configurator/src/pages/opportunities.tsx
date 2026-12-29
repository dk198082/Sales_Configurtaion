import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { AlertTriangle } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { fmtInt } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useWorkingAs } from "@/hooks/use-working-as";
import {
  OPPORTUNITIES_QUERY_KEY,
  OPPORTUNITY_COLUMNS,
  formatOpportunityValue,
  getOpportunityFilters,
  listOpportunities,
  type OpportunityColumn,
  type OpportunityFieldKey,
  mineParams,
} from "@/lib/opportunities-api";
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
const COL_WIDTHS_STORAGE_KEY = "to-quote:opportunities-col-widths:v1";

const DROPDOWN_KEYS = new Set<OpportunityFieldKey>([
  "currency", "usukin", "priceList", "rating", "status", "statusReason", "owner",
  "salesGroup", "deliveryTerm", "paymentTerm", "modeOfDelivery", "methodOfPayment", "sellingEntity",
]);

const DEFAULT_COL_WIDTHS: Record<string, number> = {
  topic: 320,
  potentialCustomer: 220,
  emailAddress: 200,
  contact: 180,
  contactEmail: 200,
  contactMobile: 150,
  contactHomePhone: 150,
  currency: 110,
  usukin: 120,
  priceList: 170,
  estRevenue: 135,
  estCloseDate: 140,
  actualRevenue: 135,
  actualCloseDate: 145,
  rating: 120,
  probability: 115,
  status: 115,
  statusReason: 140,
  owner: 175,
  accountNum: 140,
  salesGroup: 130,
  deliveryTerm: 140,
  paymentTerm: 140,
  modeOfDelivery: 155,
  methodOfPayment: 160,
  sellingEntity: 140,
  createdOn: 155,
  modifiedOn: 155,
  modifiedBy: 165,
};

function filterPlaceholder(column: OpportunityColumn) {
  if (column.kind === "money" || column.kind === "number") {
    return { placeholder: "e.g. >=1000…", title: "Enter an amount or comparison (e.g. >=1000, <50)" };
  }
  if (column.kind === "date" || column.kind === "datetime") {
    return { placeholder: "e.g. >=2027-01-01", title: "Enter part of a date (2027-03) or a comparison (e.g. >=2027-01-01, <2027-06-30)" };
  }
  return { placeholder: "Filter…", title: `Filter ${column.label}` };
}

export default function OpportunitiesPage() {
  const [, navigate] = useLocation();
  const { user, canSeeAll: isAdmin } = useWorkingAs();
  const salesOwner = !isAdmin && user ? user.name.trim() : null;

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

  useEffect(() => setPage(1), [debouncedFilters, debouncedSearch, salesOwner]);

  const effectiveMap: Record<string, string> = debouncedFilters !== "{}"
    ? Object.fromEntries(
        Object.entries(JSON.parse(debouncedFilters) as Record<string, string>).map(([key, value]) => [
          key,
          DROPDOWN_KEYS.has(key as OpportunityFieldKey) ? `=${value}` : value,
        ]),
      )
    : {};
  // My Opportunities: the server matches the owner's email or name (see mineParams), not an exact Owner filter.
  const mine = salesOwner && user ? { name: user.name, email: (user as { email?: string | null }).email ?? null } : null;
  const effective = Object.keys(effectiveMap).length > 0 ? JSON.stringify(effectiveMap) : undefined;

  const list = useQuery({
    queryKey: [...OPPORTUNITIES_QUERY_KEY, "list", page, PAGE_SIZE, effective ?? "", debouncedSearch.trim(), mine ? "mine" : "all"],
    queryFn: () =>
      listOpportunities({
        page,
        pageSize: PAGE_SIZE,
        columnFilters: effective,
        mine,
        search: debouncedSearch.trim() || undefined,
      }),
    placeholderData: keepPreviousData,
  });
  const filterOptions = useQuery({
    queryKey: [...OPPORTUNITIES_QUERY_KEY, "filters"],
    queryFn: getOpportunityFilters,
    staleTime: 300_000,
  });

  const autoTopicWidth = useMemo(() => {
    const items = list.data?.items;
    if (!items || items.length === 0) return DEFAULT_COL_WIDTHS.topic;
    return measureGridTextWidth(
      ["TOPIC", ...items.map((o) => String(o.topic ?? "(No topic)"))],
      "700 13px Inter, system-ui, -apple-system, sans-serif",
      40,
      200,
      580,
    );
  }, [list.data?.items]);

  const autoOverrides = useMemo(() => ({ topic: autoTopicWidth }), [autoTopicWidth]);
  const { effectiveWidths, totalTableWidth, hasCustomWidths, startResize, setColumnWidth, resetWidths } =
    useResizableColumns(COL_WIDTHS_STORAGE_KEY, DEFAULT_COL_WIDTHS, autoOverrides);

  function autoFitColumn(key: string) {
    const col = OPPORTUNITY_COLUMNS.find((c) => c.key === key);
    if (!col) return;
    const items = list.data?.items ?? [];
    const values = [
      col.label,
      ...items.map((o) => (key === "topic" ? String(o.topic ?? "(No topic)") : (formatOpportunityValue(col, o) ?? "—"))),
    ];
    const font = key === "topic"
      ? "700 13px Inter, system-ui, -apple-system, sans-serif"
      : "400 12px Inter, system-ui, -apple-system, sans-serif";
    setColumnWidth(key, measureGridTextWidth(values, font, 36));
  }

  async function handleExportExcel() {
    setExporting(true);
    setExportError(null);
    try {
      const qs = new URLSearchParams();
      if (effective) qs.set("columnFilters", effective);
      mineParams(mine, qs);
      if (debouncedSearch.trim()) qs.set("search", debouncedSearch.trim());
      const base = (import.meta.env.BASE_URL ?? "/").replace(/\/$/, "");
      await downloadExcelFile(
        `${base}/api/opportunities/export${qs.toString() ? `?${qs.toString()}` : ""}`,
        "opportunities-export.xlsx",
      );
    } catch {
      setExportError("Could not export opportunities to Excel. Please try again.");
    } finally {
      setExporting(false);
    }
  }

  const total = list.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const anyFilter = serializedFilters !== "{}" || globalSearch.trim().length > 0;
  const clearAllFilters = () => {
    setGlobalSearch("");
    setColumnFilters({});
    setPage(1);
  };

  const countText = total
    ? `${fmtInt((page - 1) * PAGE_SIZE + 1)}–${fmtInt(Math.min(page * PAGE_SIZE, total))} of ${fmtInt(total)} opportunities`
    : "0 opportunities";

  return (
    <div className="flex h-[calc(100dvh-3rem)] md:h-[100dvh] max-h-[100dvh] w-full min-h-0 overflow-hidden">
      <div className="flex-1 min-w-0 flex flex-col min-h-0 overflow-hidden px-4 sm:px-6 py-5 sm:py-6">
        <header className="shrink-0 flex flex-wrap items-center gap-4">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight shrink-0">
            {isAdmin ? "Opportunities" : "My Opportunities"}
          </h1>
          <UniformGridSearchBar
            inline
            value={globalSearch}
            onChange={setGlobalSearch}
            placeholder="Search Opportunities"
            testId="input-search-opportunities"
          />
        </header>

        {exportError && (
          <div role="alert" className="mt-3 rounded-sm border border-destructive/30 bg-destructive/5 px-3 py-1.5 text-xs text-destructive">
            {exportError}
          </div>
        )}
        {filterOptions.isError && (
          <div className="mt-2 rounded-sm border border-destructive/30 bg-destructive/5 px-3 py-1.5 text-xs text-destructive">
            Dropdown options unavailable. <button className="underline" onClick={() => filterOptions.refetch()}>Retry</button>
          </div>
        )}

        <div className="mt-4 flex-1 min-h-0 flex flex-col rounded-md border border-border bg-card overflow-hidden">
          <div className="flex-1 min-h-0 overflow-x-auto overflow-y-scroll">
            {list.isError ? (
              <div className="p-12 text-center">
                <AlertTriangle className="h-6 w-6 mx-auto text-destructive mb-2" />
                <p className="font-semibold">Could not load opportunities</p>
                <p className="text-sm text-muted-foreground mt-1">{(list.error as Error)?.message}</p>
                <button
                  data-testid="button-retry-list"
                  onClick={() => list.refetch()}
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
                  list.isPlaceholderData && "opacity-60",
                )}
              >
                <colgroup>
                  {OPPORTUNITY_COLUMNS.map((c) => (
                    <col key={c.key} style={{ width: `${effectiveWidths[c.key]}px` }} />
                  ))}
                </colgroup>
                <thead className="sticky top-0 z-10 bg-card">
                  <tr>
                    {OPPORTUNITY_COLUMNS.map((c) => {
                      const ph = filterPlaceholder(c);
                      return (
                        <UniformColumnHeader
                          key={c.key}
                          columnKey={c.key}
                          label={c.label}
                          value={columnFilters[c.key] ?? ""}
                          onChange={(v) => updateFilter(c.key, v)}
                          options={DROPDOWN_KEYS.has(c.key) ? (filterOptions.data?.[c.key] ?? []) : undefined}
                          disabled={filterOptions.isLoading || (Boolean(salesOwner) && c.key === "owner")}
                          placeholder={ph.placeholder}
                          title={ph.title}
                          align={"align" in c && c.align === "right" ? "right" : "left"}
                          onStartResize={startResize}
                          onAutoFit={autoFitColumn}
                        />
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {list.isLoading
                    ? Array.from({ length: 12 }).map((_, i) => (
                        <tr key={i} className="h-12">
                          {OPPORTUNITY_COLUMNS.map((c, j) => (
                            <td key={c.key} className={cn(UNIFORM_GRID_CELL_CLASS, j === 0 && "pl-4")}>
                              <Skeleton className="h-4" style={{ width: `${40 + ((i * 37 + j * 13) % 45)}%` }} />
                            </td>
                          ))}
                        </tr>
                      ))
                    : list.data?.items.map((o, i) => {
                        const href = o.id ? `/opportunities/${encodeURIComponent(o.id)}` : null;
                        return (
                          <tr
                            key={o.id ?? i}
                            data-testid={`row-opportunity-${o.id}`}
                            onClick={() => { if (href) navigate(href); }}
                            className={cn(
                              "group",
                              UNIFORM_GRID_ROW_CLASS,
                              href && "cursor-pointer",
                            )}
                          >
                            {OPPORTUNITY_COLUMNS.map((c) => {
                              if (c.key === "topic") {
                                return (
                                  <td key={c.key} className={cn(UNIFORM_GRID_CELL_CLASS, "pl-4")}>
                                    {href ? (
                                      <Link
                                        href={href}
                                        data-testid={`link-opportunity-${o.id}`}
                                        title={String(o.topic ?? "")}
                                        onClick={(e) => e.stopPropagation()}
                                        className="block truncate font-bold text-foreground hover:text-primary hover:underline"
                                      >
                                        {o.topic ?? "(No topic)"}
                                      </Link>
                                    ) : (
                                      <span className="block truncate font-bold text-foreground">
                                        {o.topic ?? "(No topic)"}
                                      </span>
                                    )}
                                  </td>
                                );
                              }
                              const formatted = formatOpportunityValue(c, o);
                              return (
                                <td
                                  key={c.key}
                                  title={formatted ?? undefined}
                                  className={cn(
                                    UNIFORM_GRID_CELL_CLASS,
                                    "truncate",
                                    c.key === "potentialCustomer" ? "font-medium text-foreground" : "text-muted-foreground",
                                    "align" in c && c.align === "right" && "text-right font-mono tabular-nums",
                                    (c.kind === "date" || c.kind === "datetime" || c.key === "currency" || c.key === "usukin" || c.key === "accountNum") && "font-mono tabular-nums",
                                    !formatted && "text-muted-foreground/45",
                                  )}
                                >
                                  {formatted ?? "—"}
                                </td>
                              );
                            })}
                          </tr>
                        );
                      })}
                </tbody>
              </table>
            )}

            {!list.isLoading && !list.isError && list.data?.items.length === 0 && (
              <div data-testid="empty-opportunities" className="p-16 text-center">
                <p className="font-semibold">No opportunities match these filters</p>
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
            toolbarTestId="opportunities-results-toolbar"
            countText={countText}
            isFetching={list.isFetching}
            hasFilters={anyFilter}
            onClearFilters={clearAllFilters}
            hasCustomWidths={hasCustomWidths}
            onResetWidths={resetWidths}
            exporting={exporting}
            exportDisabled={list.isLoading || total === 0}
            onExportExcel={() => void handleExportExcel()}
            exportTestId="button-export-opportunities"
          />
        </div>
      </div>
    </div>
  );
}
