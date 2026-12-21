import { useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { AlertTriangle, ClipboardList, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { UniformGridSearchBar, useDebouncedValue } from "@/components/uniform-grid";
import { EtoColumnHeader } from "@/components/eto/eto-column-header";
import { EtoGridCell } from "@/components/eto/eto-grid-cell";
import { EtoGridColumnPicker } from "@/components/eto/eto-grid-column-picker";
import { useEtoGridPreferences } from "@/hooks/use-eto-grid-preferences";
import { useWorkingAs } from "@/hooks/use-working-as";
import { ETO_GRID_COLUMNS, defaultGridPreferences, type GridColumn, type GridColumnId, type GridPreferences } from "@/lib/eto-grid-columns";
import { ETO_READ_KEY, etoRead, PERSONAL_VIEWS, type EtoList, type EtoUser, type PersonalView } from "@/lib/eto-api";

/**
 * ETO Requests: the ETO Request app's grid, as a Sales user sees it there (read-only; no New Request).
 * Same columns, column filters, sorting, column layout, archive visibility and personal reports, plus a
 * search box that also searches the request descriptions. Data comes live from the ETO app.
 */
const PAGE_SIZE = 50;
const STAGES = [
  ["", "All stages"], ["draft", "Draft"], ["art-review", "ART Review"],
  ["engineering-review", "Engineering Review"], ["production-review", "Production Review"],
  ["art-final-review", "ART Final Review"], ["quoted", "Quoted"], ["won", "Won"],
  ["declined", "Declined"], ["lost", "Lost"], ["abandoned", "Abandoned"],
] as const;
const SYSTEM_TYPES = ["ST", "SL", "Impact", "MFI", "HDVT", "Other"] as const;
const AUTHORS = [
  ["submittedByName", "Sales", "submittedById"],
  ["artReviewEnteredByName", "ART Review", "artReviewEnteredById"],
  ["engineeringEnteredByName", "Engineering", "engineeringEnteredById"],
  ["productionEnteredByName", "Production", "productionEnteredById"],
  ["artFinalEnteredByName", "ART Final", "artFinalEnteredById"],
] as const;
const selectClass = "h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground";

export default function EtoRequestsPage() {
  const [, navigate] = useLocation();
  const { user } = useWorkingAs();
  const userId = user?.id ?? null;
  const { preferences, update: updatePreferences, saveError } = useEtoGridPreferences(userId ?? undefined);
  const users = useQuery({
    queryKey: [...ETO_READ_KEY, "users", userId],
    queryFn: () => etoRead<EtoUser[]>("/users", userId),
    enabled: Boolean(userId),
    staleTime: 5 * 60_000,
  });
  const sortedUsers = [...(users.data ?? [])].sort((a, b) => a.name.localeCompare(b.name));
  const userLabel = (u: EtoUser) =>
    sortedUsers.some((other) => other.id !== u.id && other.name === u.name) ? `${u.name} (${u.email})` : u.name;

  const [search, setSearch] = useState("");
  const debouncedSearch = useDebouncedValue(search.trim(), 350);
  const [filters, setFilters] = useState<Record<string, string>>({});
  const [debouncedFilters, setDebouncedFilters] = useState("{}");
  // "Open report" links from the home page: /eto-requests?view=assigned (and &overdue=true).
  const startParams = new URLSearchParams(typeof window === "undefined" ? "" : window.location.search);
  const startView = PERSONAL_VIEWS.some(([key]) => key === startParams.get("view")) ? (startParams.get("view") as PersonalView) : "";
  const [personalView, setPersonalView] = useState<PersonalView | "">(startView);
  const [stage, setStage] = useState("");
  const [assignee, setAssignee] = useState("");
  const [archive, setArchive] = useState<"active" | "archived" | "all">("active");
  const [overdue, setOverdue] = useState(startParams.get("overdue") === "true");
  const [page, setPage] = useState(1);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedFilters(JSON.stringify(Object.fromEntries(Object.entries(filters).filter(([, v]) => v.trim()))));
      setPage(1);
    }, 350);
    return () => clearTimeout(timer);
  }, [filters]);
  useEffect(() => setPage(1), [debouncedSearch]);

  const visibleColumns = preferences.order.filter((id) => !preferences.hidden.includes(id))
    .map((id) => ETO_GRID_COLUMNS.find((c) => c.id === id)!);
  const widthOf = (column: GridColumn) => preferences.widths[column.id] ?? column.width;

  const params = {
    page, limit: PAGE_SIZE, archive, columnFilters: debouncedFilters,
    sortBy: preferences.sort?.column, sortDirection: preferences.sort?.direction,
    personalView: personalView || undefined,
    stage: stage || undefined,
    assigneeId: assignee || undefined,
    overdue: overdue || undefined,
    search: debouncedSearch || undefined,
  };
  const list = useQuery({
    queryKey: [...ETO_READ_KEY, "list", userId, params],
    queryFn: () => etoRead<EtoList>("/eto-requests", userId, params),
    enabled: Boolean(userId),
    placeholderData: keepPreviousData,
    refetchInterval: 30_000,
  });

  const filter = (key: string) => ({
    value: filters[key] ?? "",
    onChange: (value: string) => setFilters((current) => ({ ...current, [key]: value })),
  });
  const clearFilters = () => {
    setFilters({}); setDebouncedFilters("{}"); setStage(""); setAssignee("");
    setArchive("active"); setOverdue(false); setPersonalView(""); setSearch(""); setPage(1);
  };
  const items = list.data?.items ?? [];
  const hasFilters = Boolean(Object.values(filters).some(Boolean) || personalView || stage || assignee || overdue || archive !== "active" || search.trim());

  function changeLayout(next: GridPreferences) {
    const newlyHidden = next.hidden.filter((id) => !preferences.hidden.includes(id));
    const keys = ETO_GRID_COLUMNS.filter((c) => newlyHidden.includes(c.id) && !!filters[c.filter]).map((c) => c.filter as string);
    if (keys.length) setFilters((current) => Object.fromEntries(Object.entries(current).filter(([key]) => !keys.includes(key))));
    if (newlyHidden.includes("stage")) { setStage(""); setOverdue(false); setPage(1); }
    if (newlyHidden.includes("assigneeName")) { setAssignee(""); setPage(1); }
    updatePreferences(next);
  }
  function toggleColumn(id: GridColumnId) {
    const hidden = preferences.hidden.includes(id) ? preferences.hidden.filter((k) => k !== id) : [...preferences.hidden, id];
    if (hidden.length < ETO_GRID_COLUMNS.length) changeLayout({ ...preferences, hidden });
  }
  function sortColumn(id: GridColumnId) {
    const current = preferences.sort;
    updatePreferences({ ...preferences, sort: current?.column !== id ? { column: id, direction: "asc" } :
      current.direction === "asc" ? { column: id, direction: "desc" } : undefined });
    setPage(1);
  }
  const usersPlaceholder = (what: string) => (users.isLoading ? `Loading ${what}…` : users.isError ? `${what[0].toUpperCase()}${what.slice(1)} unavailable` : `All ${what}`);

  function columnHeader(column: GridColumn) {
    const props = {
      title: column.label, width: widthOf(column),
      sortDirection: preferences.sort?.column === column.id ? preferences.sort.direction : undefined,
      onSort: () => sortColumn(column.id),
      onResize: (width: number) => updatePreferences({ ...preferences, widths: { ...preferences.widths, [column.id]: width } }),
      onResetWidth: () => updatePreferences({ ...preferences, widths: { ...preferences.widths, [column.id]: column.width } }),
    };
    if (column.id === "machineType") return <EtoColumnHeader key={column.id} {...props} active={!!filters.machineType}>
      <select aria-label="Filter System Type value" className={selectClass} value={filters.machineType ?? ""}
        onChange={(e) => filter("machineType").onChange(e.target.value)}>
        <option value="">All system types</option>
        {SYSTEM_TYPES.map((v) => <option key={v} value={v}>{v}</option>)}
      </select>
    </EtoColumnHeader>;
    if (column.id === "stage") return <EtoColumnHeader key={column.id} {...props} active={!!stage || overdue}>
      <select aria-label="Filter Stage value" className={selectClass} value={stage} onChange={(e) => { setStage(e.target.value); setPage(1); }}>
        {STAGES.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
      </select>
      <label className="flex items-center gap-2"><input type="checkbox" checked={overdue} onChange={(e) => { setOverdue(e.target.checked); setPage(1); }} />Overdue only</label>
    </EtoColumnHeader>;
    if (column.id === "assigneeName") return <EtoColumnHeader key={column.id} {...props} active={!!assignee}>
      <select aria-label="Filter Assignee value" className={selectClass} disabled={users.isLoading || users.isError} value={assignee}
        onChange={(e) => { setAssignee(e.target.value); setPage(1); }}>
        <option value="">{usersPlaceholder("assignees")}</option>
        <option value="-1">Unassigned</option>
        {sortedUsers.map((u) => <option key={u.id} value={u.id}>{userLabel(u)}</option>)}
      </select>
    </EtoColumnHeader>;
    const author = AUTHORS.find(([key]) => key === column.id);
    if (author) return <EtoColumnHeader key={column.id} {...props} active={!!filters[author[2]]}>
      <select aria-label={`Filter ${column.label} value`} className={selectClass} disabled={users.isLoading || users.isError}
        value={filters[author[2]] ?? ""} onChange={(e) => filter(author[2]).onChange(e.target.value)}>
        <option value="">{usersPlaceholder("users")}</option>
        {sortedUsers.map((u) => <option key={u.id} value={String(u.id)}>{userLabel(u)}</option>)}
      </select>
      <p className="text-xs text-muted-foreground">{column.id === "submittedByName" ? "Request submitted by" : column.id === "artReviewEnteredByName" ? "Employee who completed ART Review" : "Employee who last saved the output"}</p>
    </EtoColumnHeader>;
    return <EtoColumnHeader key={column.id} {...props} {...filter(column.filter)} type={"date" in column ? "date" : "text"}>
      {"date" in column && <p className="text-xs text-muted-foreground">{column.id === "dueDate" ? "Filter by due date." : "Filter by recorded date (UTC)."}</p>}
    </EtoColumnHeader>;
  }

  const total = list.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil((list.data?.totalGroups ?? 0) / PAGE_SIZE));
  const detailHref = (id: number, recordKey?: string) => `/eto-requests/${id}${recordKey ? `?recordKey=${encodeURIComponent(recordKey)}` : ""}`;

  return (
    <div className="flex h-[calc(100dvh-3rem)] md:h-[100dvh] max-h-[100dvh] w-full min-h-0 overflow-hidden">
      <div className="flex-1 min-w-0 flex flex-col min-h-0 overflow-hidden px-4 sm:px-6 py-5 sm:py-6">
        <header className="shrink-0 flex flex-wrap items-center gap-4">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight shrink-0">ETO Requests</h1>
          <UniformGridSearchBar
            inline
            value={search}
            onChange={setSearch}
            placeholder="Search ETO requests, including descriptions"
            testId="input-search-eto-requests"
          />
        </header>

        <div className="mt-3 shrink-0 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <EtoGridColumnPicker preferences={preferences} onChange={changeLayout} onToggle={toggleColumn}
              onReset={() => { changeLayout(defaultGridPreferences()); setPage(1); }} />
            <label className="flex items-center gap-2 text-sm text-muted-foreground">Report
              <select aria-label="Personal report" data-testid="select-eto-report" className={`${selectClass} w-auto`} value={personalView}
                onChange={(e) => { setPersonalView(e.target.value as PersonalView | ""); setPage(1); }}>
                <option value="">All requests</option>
                {PERSONAL_VIEWS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
            <label className="flex items-center gap-2 text-sm text-muted-foreground">Archive visibility
              <select aria-label="Archive visibility" className={`${selectClass} w-auto`} value={archive}
                onChange={(e) => { setArchive(e.target.value as typeof archive); setPage(1); }}>
                <option value="active">Active ETOs</option><option value="archived">Archived workspace ETOs</option><option value="all">Active and archived ETOs</option>
              </select>
            </label>
            {hasFilters && <Button variant="outline" size="sm" onClick={clearFilters} data-testid="button-clear-eto-filters">Clear all filters</Button>}
          </div>
          <div className="flex items-center gap-3 text-sm text-muted-foreground">
            {preferences.sort && <Button variant="ghost" size="sm" onClick={() => { updatePreferences({ ...preferences, sort: undefined }); setPage(1); }}>
              Sorted by {ETO_GRID_COLUMNS.find((c) => c.id === preferences.sort?.column)?.label} ({preferences.sort.direction}) <X className="ml-2 h-3.5 w-3.5" />
            </Button>}
            <span data-testid="text-eto-count">{list.data ? `${total} request${total === 1 ? "" : "s"}` : ""}</span>
          </div>
        </div>
        {saveError && <p role="status" className="mt-2 text-sm text-amber-700">This browser blocked saving your grid layout. Changes work now but may not remain after you leave.</p>}

        <div className="mt-3 flex-1 min-h-0 flex flex-col rounded-md border border-border bg-card overflow-hidden">
          <div className="flex-1 min-h-0 overflow-x-auto overflow-y-auto">
            {!userId ? (
              <p className="p-12 text-center text-sm text-muted-foreground">Choose who you are working as to see ETO requests.</p>
            ) : list.isError ? (
              <div className="p-12 text-center" data-testid="eto-list-error">
                <AlertTriangle className="h-6 w-6 mx-auto text-destructive mb-2" />
                <p className="font-semibold">Could not load ETO requests</p>
                <p className="text-sm text-muted-foreground mt-1">{(list.error as Error)?.message}</p>
                <Button variant="outline" size="sm" className="mt-3" onClick={() => list.refetch()}>Retry</Button>
              </div>
            ) : (
              <table className={`table-fixed border-separate border-spacing-0 text-sm ${list.isPlaceholderData ? "opacity-60" : ""}`}
                style={{ minWidth: "100%", width: visibleColumns.reduce((t, c) => t + widthOf(c), 0) }}>
                <colgroup>{visibleColumns.map((c) => <col key={c.id} style={{ width: widthOf(c) }} />)}</colgroup>
                <thead className="sticky top-0 z-10 bg-card"><tr>{visibleColumns.map(columnHeader)}</tr></thead>
                <tbody>
                  {list.isLoading ? <tr><td colSpan={visibleColumns.length} className="p-4"><Skeleton className="h-24 w-full" /></td></tr>
                    : items.length === 0 ? <tr><td colSpan={visibleColumns.length} className="p-12 text-center text-muted-foreground" data-testid="empty-eto-requests">
                      <ClipboardList className="mx-auto mb-3 h-8 w-8" />No ETO requests found.
                      {hasFilters && <div className="mt-3"><Button variant="outline" onClick={clearFilters}>Clear all filters</Button></div>}
                    </td></tr>
                    : items.map((eto) => <tr key={eto.id} data-testid={`row-eto-${eto.id}`} className="h-12 cursor-pointer transition-colors hover:bg-muted/25"
                      onClick={() => navigate(detailHref(eto.id, eto.recordKey))}>
                      {visibleColumns.map((column, index) => <td key={column.id} className="overflow-hidden border-b border-border px-3 py-2 text-[13px] text-muted-foreground">
                        {index === 0 ? <Link className="block rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          onClick={(e) => e.stopPropagation()} href={detailHref(eto.id, eto.recordKey)}>
                          <EtoGridCell eto={eto} column={column.id} />
                        </Link> : <EtoGridCell eto={eto} column={column.id} />}
                      </td>)}
                    </tr>)}
                </tbody>
              </table>
            )}
          </div>
          {list.data && pages > 1 && <div className="shrink-0 flex items-center justify-between border-t border-border px-4 py-2 text-sm text-muted-foreground">
            <span>Page {page} of {pages} · {total} requests</span>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((v) => Math.max(1, v - 1))}>Previous</Button>
              <Button variant="outline" size="sm" disabled={page >= pages} onClick={() => setPage((v) => v + 1)}>Next</Button>
            </div>
          </div>}
        </div>
      </div>
    </div>
  );
}
