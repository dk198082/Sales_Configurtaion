import { useEffect, useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, FileCheck2, FilePlus2 } from "lucide-react";
import {
  listProposals,
  formatProposalScope,
  PROPOSALS_QUERY_KEY,
  type ProposalStatus,
  type ProposalSummary,
} from "@/lib/proposals-api";
import { Skeleton } from "@/components/ui/skeleton";
import { fmtInt } from "@/lib/format";
import { cn } from "@/lib/utils";
import { OpportunityPickerDialog } from "@/components/opportunity-picker-dialog";
import { useWorkingAs } from "@/hooks/use-working-as";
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
const COL_WIDTHS_STORAGE_KEY = "to-quote:proposals-col-widths:v2";

type ProposalViewFilter = "open" | "activated" | "all" | "archived";

const OPEN_STATUSES = new Set<ProposalStatus>(["draft", "sent"]);

const STATUS_LABELS: Record<ProposalStatus, string> = {
  draft: "Draft",
  sent: "Active",
  accepted: "Accepted",
  ordered: "Ordered",
  archived: "Archived",
};

const STATUS_BADGE: Record<ProposalStatus, string> = {
  draft: "border-slate-500/60 bg-slate-100 text-slate-800",
  sent: "border-amber-500/70 bg-amber-500/15 text-amber-900",
  accepted: "border-emerald-600/70 bg-emerald-500/15 text-emerald-900",
  ordered: "border-teal-600/70 bg-teal-600/15 text-teal-900",
  archived: "border-muted-foreground/40 bg-muted text-muted-foreground",
};

const STATUS_DOT: Record<ProposalStatus, string> = {
  draft: "bg-slate-600",
  sent: "bg-amber-500",
  accepted: "bg-emerald-600",
  ordered: "bg-teal-600",
  archived: "bg-muted-foreground",
};

const DEFAULT_COL_WIDTHS: Record<string, number> = {
  proposalNumber: 235,
  customer: 240,
  priceListLabel: 160,
  scope: 195,
  total: 125,
  quoteDate: 115,
  status: 130,
};

function formatCurrency(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

function formatScope(p: ProposalSummary): string {
  return formatProposalScope(p);
}

export default function ProposalsPage() {
  const [, navigate] = useLocation();
  const { user, canSeeAll: isAdmin } = useWorkingAs();
  const salesOwner = !isAdmin && user ? user.name.trim() : undefined;

  const [search, setSearch] = useState("");
  const [viewFilter, setViewFilter] = useState<ProposalViewFilter>(() => {
    try {
      const param = new URLSearchParams(window.location.search).get("status")?.trim().toLowerCase();
      if (param === "closed" || param === "archived") return "archived";
      if (param === "active" || param === "sent" || param === "activated") return "activated";
      if (param === "accepted" || param === "ordered") return "all";
    } catch {
      // ignore
    }
    return "open";
  });
  const [columnFilters, setColumnFilters] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {};
    try {
      const param = new URLSearchParams(window.location.search).get("status")?.trim().toLowerCase();
      const normalized = param === "closed" ? "archived" : param === "generated" ? "draft" : param === "active" ? "sent" : param;
      if (normalized && normalized in STATUS_LABELS) {
        initial.status = STATUS_LABELS[normalized as ProposalStatus];
      }
    } catch {
      // ignore
    }
    return initial;
  });
  const [page, setPage] = useState(1);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const debouncedSearch = useDebouncedValue(search);

  const proposalsQuery = useQuery({
    queryKey: [...PROPOSALS_QUERY_KEY, { search: debouncedSearch, preparedBy: salesOwner ?? "all", userId: isAdmin ? "all" : (user?.id ?? null) }],
    queryFn: () => listProposals({
      search: debouncedSearch,
      preparedBy: salesOwner,
      createdByUserId: isAdmin ? undefined : user?.id,
    }),
  });

  const rawItems = proposalsQuery.data?.items ?? [];

  const viewCounts = useMemo(() => {
    let open = 0;
    let activated = 0;
    let archived = 0;
    for (const p of rawItems) {
      if (OPEN_STATUSES.has(p.status)) open++;
      if (p.status === "sent") activated++;
      else if (p.status === "archived") archived++;
    }
    return { open, activated, all: rawItems.length, archived };
  }, [rawItems]);

  const priceListOptions = useMemo(() => {
    const set = new Set<string>();
    for (const p of rawItems) if (p.priceListLabel) set.add(p.priceListLabel);
    return Array.from(set).sort();
  }, [rawItems]);

  const filteredItems = useMemo(() => {
    return rawItems.filter((p) => {
      if (viewFilter === "open" && !OPEN_STATUSES.has(p.status)) return false;
      if (viewFilter === "activated" && p.status !== "sent") return false;
      if (viewFilter === "archived" && p.status !== "archived") return false;

      const fNum = (columnFilters.proposalNumber ?? "").trim().toLowerCase();
      if (fNum && !p.proposalNumber.toLowerCase().includes(fNum)) return false;

      const fCust = (columnFilters.customer ?? "").trim().toLowerCase();
      if (fCust && ![p.customerCompany, p.endUser, p.preparedBy].some((v) => (v ?? "").toLowerCase().includes(fCust))) {
        return false;
      }

      const fPl = (columnFilters.priceListLabel ?? "").trim().toLowerCase();
      if (fPl && p.priceListLabel.toLowerCase() !== fPl) return false;

      const fScope = (columnFilters.scope ?? "").trim().toLowerCase();
      if (fScope && !formatScope(p).toLowerCase().includes(fScope)) return false;

      const fTotal = (columnFilters.total ?? "").trim().toLowerCase();
      if (fTotal) {
        const totalsText = p.totals.map((t) => `${formatCurrency(t.net, t.currency)} ${t.net}`).join(" ").toLowerCase();
        if (!totalsText.includes(fTotal)) return false;
      }

      const fDate = (columnFilters.quoteDate ?? "").trim().toLowerCase();
      if (fDate && !p.quoteDate.toLowerCase().includes(fDate)) return false;

      const fStatus = (columnFilters.status ?? "").trim().toLowerCase();
      if (fStatus) {
        const expectedStatus = fStatus === "active" ? "sent" : fStatus;
        if (p.status.toLowerCase() !== expectedStatus) return false;
      }

      return true;
    });
  }, [rawItems, viewFilter, columnFilters]);

  useEffect(() => setPage(1), [debouncedSearch, viewFilter, columnFilters, salesOwner]);

  const total = filteredItems.length;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const pagedItems = filteredItems.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const { effectiveWidths, totalTableWidth, hasCustomWidths, startResize, setColumnWidth, resetWidths } =
    useResizableColumns(COL_WIDTHS_STORAGE_KEY, DEFAULT_COL_WIDTHS);

  function autoFitColumn(key: string) {
    const texts: string[] = [key];
    for (const p of pagedItems) {
      if (key === "proposalNumber") texts.push(`${p.proposalNumber} Rev ${p.revisionId}`);
      else if (key === "customer") texts.push(p.customerCompany);
      else if (key === "priceListLabel") texts.push(p.priceListLabel);
      else if (key === "scope") texts.push(formatScope(p));
      else if (key === "total") texts.push(p.totals.map((t) => formatCurrency(t.net, t.currency)).join(" "));
      else if (key === "quoteDate") texts.push(p.quoteDate);
      else if (key === "status") texts.push(STATUS_LABELS[p.status] ?? p.status);
    }
    setColumnWidth(key, measureGridTextWidth(texts, "500 13px Inter, system-ui, -apple-system, sans-serif", 48));
  }

  const updateFilter = (key: string, value: string) =>
    setColumnFilters((current) => ({ ...current, [key]: value }));

  const hasColumnFilters = Object.values(columnFilters).some((v) => v.trim().length > 0);
  const anyFilter = search.trim().length > 0 || hasColumnFilters;
  const clearAllFilters = () => {
    setSearch("");
    setColumnFilters({});
    setPage(1);
  };

  async function handleExportExcel() {
    setExporting(true);
    setExportError(null);
    try {
      const qs = new URLSearchParams();
      if (debouncedSearch.trim()) qs.set("search", debouncedSearch.trim());
      // Same rule as the screen: created by you, or Prepared By you.
      if (salesOwner) qs.set("preparedBy", salesOwner);
      if (!isAdmin && user?.id) qs.set("createdByUserId", String(user.id));
      if (viewFilter !== "all") qs.set("view", viewFilter);
      if (hasColumnFilters) qs.set("columnFilters", JSON.stringify(columnFilters));
      const base = (import.meta.env.BASE_URL ?? "/").replace(/\/$/, "");
      await downloadExcelFile(
        `${base}/api/proposals/export${qs.toString() ? `?${qs.toString()}` : ""}`,
        "proposals-export.xlsx",
      );
    } catch {
      setExportError("Could not export proposals to Excel. Please try again.");
    } finally {
      setExporting(false);
    }
  }

  const countText = total
    ? `${fmtInt((page - 1) * PAGE_SIZE + 1)}–${fmtInt(Math.min(page * PAGE_SIZE, total))} of ${fmtInt(total)} proposals`
    : "0 proposals";

  return (
    <div className="flex h-[calc(100dvh-3rem)] md:h-[100dvh] max-h-[100dvh] w-full min-h-0 overflow-hidden">
      <div className="flex-1 min-w-0 flex flex-col min-h-0 overflow-hidden px-4 sm:px-6 py-5 sm:py-6">
        <header className="shrink-0 flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-1 min-w-0 flex-wrap items-center gap-2.5">
            <h1 className="text-2xl sm:text-3xl font-bold tracking-tight shrink-0">
              {isAdmin ? "Proposals" : "My Proposals"}
            </h1>
            <UniformGridSearchBar
              inline
              value={search}
              onChange={setSearch}
              placeholder="Search Proposals"
              testId="input-search-proposals"
            />
            <div
              role="tablist"
              aria-label="Proposal view filter"
              data-testid="proposals-view-toggle"
              className="inline-flex shrink-0 rounded-sm border border-border bg-card p-0.5"
            >
              {(
                [
                  { id: "open", label: "Open Proposals", count: viewCounts.open },
                  { id: "activated", label: "Activated", count: viewCounts.activated },
                  { id: "all", label: "All Proposals", count: viewCounts.all },
                  { id: "archived", label: "Archived Proposals", count: viewCounts.archived },
                ] as const
              ).map((tab) => {
                const active = viewFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    data-testid={`button-proposals-view-${tab.id}`}
                    onClick={() => {
                      setViewFilter(tab.id);
                      setColumnFilters((current) => {
                        if (!current.status) return current;
                        const { status: _removed, ...rest } = current;
                        return rest;
                      });
                    }}
                    className={cn(
                      "inline-flex h-8 cursor-pointer items-center gap-1 rounded-sm px-2 text-xs font-medium whitespace-nowrap transition-colors",
                      active
                        ? "bg-primary text-primary-foreground"
                        : "bg-card text-foreground hover:bg-muted",
                    )}
                  >
                    <span>{tab.label}</span>
                    <span
                      className={cn(
                        "rounded-sm px-1 py-0.5 font-mono text-[10px] tabular-nums",
                        active ? "bg-primary-foreground/15 text-primary-foreground" : "bg-muted text-muted-foreground",
                      )}
                    >
                      {fmtInt(tab.count)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
          <button
            type="button"
            data-testid="button-proposals-new"
            onClick={() => setPickerOpen(true)}
            className="inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 rounded-sm bg-primary px-3.5 text-sm font-medium text-primary-foreground whitespace-nowrap hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <FilePlus2 aria-hidden="true" className="h-4 w-4" />
            New Proposal
          </button>
        </header>

        {exportError && (
          <div role="alert" className="mt-3 shrink-0 rounded-sm border border-destructive/30 bg-destructive/5 px-3 py-1.5 text-xs text-destructive">
            {exportError}
          </div>
        )}

        <div className="mt-4 flex-1 min-h-0 flex flex-col rounded-md border border-border bg-card overflow-hidden">
          <div className="flex-1 min-h-0 overflow-x-auto overflow-y-scroll">
            {proposalsQuery.isError ? (
              <div role="alert" className="p-12 text-center">
                <AlertTriangle className="h-6 w-6 mx-auto text-destructive mb-2" />
                <p className="font-semibold">Could not load proposals</p>
                <button
                  type="button"
                  onClick={() => proposalsQuery.refetch()}
                  className="mt-3 text-sm px-3 py-1.5 border border-border rounded-sm hover:bg-muted cursor-pointer"
                >
                  Retry
                </button>
              </div>
            ) : (
              <table
                data-testid="proposals-table"
                style={{ width: `${Math.max(totalTableWidth, 100)}px`, minWidth: "100%" }}
                className="border-separate border-spacing-0 table-fixed text-left text-sm"
              >
                <colgroup>
                  {Object.keys(DEFAULT_COL_WIDTHS).map((key) => (
                    <col key={key} style={{ width: `${effectiveWidths[key]}px` }} />
                  ))}
                </colgroup>
                <thead className="sticky top-0 z-10 bg-card">
                  <tr>
                    <UniformColumnHeader
                      columnKey="proposalNumber"
                      label="Proposal #"
                      value={columnFilters.proposalNumber ?? ""}
                      onChange={(v) => updateFilter("proposalNumber", v)}
                      onStartResize={startResize}
                      onAutoFit={autoFitColumn}
                    />
                    <UniformColumnHeader
                      columnKey="customer"
                      label="Customer"
                      value={columnFilters.customer ?? ""}
                      onChange={(v) => updateFilter("customer", v)}
                      onStartResize={startResize}
                      onAutoFit={autoFitColumn}
                    />
                    <UniformColumnHeader
                      columnKey="priceListLabel"
                      label="Price List"
                      value={columnFilters.priceListLabel ?? ""}
                      onChange={(v) => updateFilter("priceListLabel", v)}
                      options={priceListOptions}
                      onStartResize={startResize}
                      onAutoFit={autoFitColumn}
                    />
                    <UniformColumnHeader
                      columnKey="scope"
                      label="Scope"
                      value={columnFilters.scope ?? ""}
                      onChange={(v) => updateFilter("scope", v)}
                      onStartResize={startResize}
                      onAutoFit={autoFitColumn}
                    />
                    <UniformColumnHeader
                      columnKey="total"
                      label="Total"
                      align="right"
                      value={columnFilters.total ?? ""}
                      onChange={(v) => updateFilter("total", v)}
                      onStartResize={startResize}
                      onAutoFit={autoFitColumn}
                    />
                    <UniformColumnHeader
                      columnKey="quoteDate"
                      label="Date"
                      value={columnFilters.quoteDate ?? ""}
                      onChange={(v) => updateFilter("quoteDate", v)}
                      onStartResize={startResize}
                      onAutoFit={autoFitColumn}
                    />
                    <UniformColumnHeader
                      columnKey="status"
                      label="Status"
                      value={columnFilters.status ?? ""}
                      onChange={(v) => updateFilter("status", v)}
                      options={
                        viewFilter === "open"
                          ? ["Draft", "Active"]
                          : viewFilter === "archived"
                            ? ["Archived"]
                            : ["Draft", "Active", "Accepted", "Ordered", "Archived"]
                      }
                      onStartResize={startResize}
                      onAutoFit={autoFitColumn}
                    />
                  </tr>
                </thead>
                <tbody>
                  {proposalsQuery.isLoading
                    ? Array.from({ length: 6 }).map((_, i) => (
                        <tr key={i} className="h-12">
                          {Object.keys(DEFAULT_COL_WIDTHS).map((key, j) => (
                            <td key={key} className={cn(UNIFORM_GRID_CELL_CLASS, j === 0 && "pl-4")}>
                              <Skeleton className="h-4 w-3/4" />
                            </td>
                          ))}
                        </tr>
                      ))
                    : pagedItems.map((proposal) => (
                        <tr
                          key={proposal.id}
                          data-testid={`proposal-row-${proposal.id}`}
                          onClick={() => navigate(`/proposals/${proposal.id}`)}
                          className={cn(UNIFORM_GRID_ROW_CLASS, "cursor-pointer")}
                        >
                          <td className={cn(UNIFORM_GRID_CELL_CLASS, "pl-4 font-mono font-semibold whitespace-nowrap")}>
                            <Link
                              href={`/proposals/${proposal.id}`}
                              onClick={(e) => e.stopPropagation()}
                              className="text-foreground hover:text-primary hover:underline"
                            >
                              {proposal.proposalNumber}
                            </Link>
                            <span className="ml-2 inline-flex items-center rounded-sm border border-border bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                              Rev {proposal.revisionId}
                            </span>
                          </td>
                          <td className={UNIFORM_GRID_CELL_CLASS}>
                            <div className="truncate font-medium text-foreground">{proposal.customerCompany}</div>
                            {(proposal.endUser || proposal.preparedBy) && (
                              <div className="mt-0.5 truncate text-[11px] leading-tight text-muted-foreground">
                                {proposal.endUser ? `End user: ${proposal.endUser}` : ""}
                                {proposal.endUser && proposal.preparedBy ? " · " : ""}
                                {proposal.preparedBy ? `Prepared by ${proposal.preparedBy}` : ""}
                              </div>
                            )}
                          </td>
                          <td className={cn(UNIFORM_GRID_CELL_CLASS, "text-muted-foreground truncate")}>
                            {proposal.priceListLabel}
                          </td>
                          <td className={cn(UNIFORM_GRID_CELL_CLASS, "text-muted-foreground truncate")}>
                            {formatScope(proposal)}
                          </td>
                          <td className={cn(UNIFORM_GRID_CELL_CLASS, "text-right font-mono tabular-nums whitespace-nowrap")}>
                            {proposal.totals.length > 0 ? (
                              <div className="space-y-0.5">
                                {proposal.totals.map((entry) => (
                                  <div key={entry.currency} className="font-semibold text-foreground">
                                    {formatCurrency(entry.net, entry.currency)}
                                  </div>
                                ))}
                              </div>
                            ) : (
                              <span className="text-muted-foreground">—</span>
                            )}
                          </td>
                          <td className={cn(UNIFORM_GRID_CELL_CLASS, "font-mono text-muted-foreground whitespace-nowrap")}>
                            {proposal.quoteDate}
                          </td>
                          <td className={cn(UNIFORM_GRID_CELL_CLASS, "whitespace-nowrap")}>
                            <span
                              data-testid={`badge-proposal-status-${proposal.id}`}
                              className={cn(
                                "inline-flex items-center gap-1.5 rounded-sm border px-2.5 py-0.5 text-xs font-bold uppercase tracking-wide",
                                STATUS_BADGE[proposal.status] ?? STATUS_BADGE.draft,
                              )}
                            >
                              <span
                                aria-hidden="true"
                                className={cn("h-2 w-2 rounded-full", STATUS_DOT[proposal.status] ?? STATUS_DOT.draft)}
                              />
                              {STATUS_LABELS[proposal.status] ?? proposal.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                </tbody>
              </table>
            )}

            {!proposalsQuery.isLoading && !proposalsQuery.isError && pagedItems.length === 0 && (
              <div data-testid="proposals-empty-state" className="p-16 text-center">
                <FileCheck2 aria-hidden="true" className="mx-auto h-8 w-8 text-muted-foreground/50" />
                <p className="mt-2 font-semibold">
                  {anyFilter ? "No proposals match these filters" : "No saved proposals yet"}
                </p>
                {anyFilter && (
                  <button
                    type="button"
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
            toolbarTestId="proposals-results-toolbar"
            countText={countText}
            isFetching={proposalsQuery.isFetching}
            hasFilters={anyFilter}
            onClearFilters={clearAllFilters}
            hasCustomWidths={hasCustomWidths}
            onResetWidths={resetWidths}
            exporting={exporting}
            exportDisabled={proposalsQuery.isLoading || total === 0}
            onExportExcel={() => void handleExportExcel()}
            exportTestId="button-export-proposals"
          />
        </div>
      </div>

      <OpportunityPickerDialog open={pickerOpen} onOpenChange={setPickerOpen} />
    </div>
  );
}
