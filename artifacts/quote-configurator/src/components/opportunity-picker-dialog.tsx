import { useEffect, useMemo, useState } from "react";
import { useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ChevronLeft, ChevronRight, Search } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useDebouncedValue } from "@/components/uniform-grid";
import {
  listOpportunities,
  OPPORTUNITIES_QUERY_KEY,
  startProposalFromOpportunity,
  type Opportunity,
} from "@/lib/opportunities-api";
import { useWorkingAs } from "@/hooks/use-working-as";

const PICKER_PAGE_SIZE = 50;

export function OpportunityPickerDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [, navigate] = useLocation();
  const { user, canSeeAll: isAdmin } = useWorkingAs();
  const salesOwner = !isAdmin && user ? user.name.trim() : "";
  const canLoad = isAdmin || Boolean(salesOwner);
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const debouncedSearch = useDebouncedValue(search, 200);

  useEffect(() => {
    setPage(1);
  }, [debouncedSearch, salesOwner, isAdmin, open]);

  const columnFilters = useMemo(
    () => (salesOwner ? JSON.stringify({ owner: salesOwner }) : undefined),
    [salesOwner],
  );

  const query = useQuery({
    queryKey: [...OPPORTUNITIES_QUERY_KEY, "picker", isAdmin ? "all" : salesOwner, debouncedSearch, page],
    queryFn: () =>
      listOpportunities({
        page,
        pageSize: PICKER_PAGE_SIZE,
        search: debouncedSearch.trim() || undefined,
        columnFilters,
      }),
    enabled: open && canLoad,
  });

  const items = query.data?.items ?? [];
  const total = query.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PICKER_PAGE_SIZE));

  function handleSelect(opportunity: Opportunity) {
    const target = startProposalFromOpportunity(opportunity, "/proposals");
    onOpenChange(false);
    setSearch("");
    setPage(1);
    navigate(target);
    window.scrollTo(0, 0);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next);
        if (!next) {
          setSearch("");
          setPage(1);
        }
      }}
    >
      <DialogContent className="max-w-3xl" data-testid="dialog-opportunity-picker">
        <DialogHeader>
          <DialogTitle>Select an Opportunity</DialogTitle>
          <DialogDescription className="sr-only">
            Select an open opportunity to start a new proposal.
          </DialogDescription>
        </DialogHeader>

        {canLoad && (
          <div className="relative">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            />
            <input
              type="search"
              data-testid="input-opportunity-picker-search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter by topic, customer, region, or price list…"
              className="h-9 w-full rounded-sm border border-input bg-background pl-9 pr-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            />
          </div>
        )}

        <div className="max-h-[420px] overflow-auto rounded-md border border-border bg-card">
          {!canLoad ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              No active user selected. Choose a user under <strong>Working as</strong> in the sidebar.
            </div>
          ) : query.isLoading ? (
            <div className="space-y-2.5 p-4">
              {Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : query.isError ? (
            <div role="alert" className="p-8 text-center">
              <AlertTriangle className="mx-auto mb-2 h-5 w-5 text-destructive" />
              <p className="text-sm font-medium">Could not load open opportunities</p>
              <p className="mt-1 text-xs text-muted-foreground">
                {(query.error as Error)?.message ?? "Please try again."}
              </p>
              <button
                type="button"
                onClick={() => query.refetch()}
                className="mt-3 cursor-pointer rounded-sm border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted"
              >
                Retry
              </button>
            </div>
          ) : items.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              {search.trim()
                ? `No open opportunities match "${search.trim()}".`
                : isAdmin
                  ? "No open opportunities found."
                  : `No open opportunities found for ${salesOwner}.`}
            </div>
          ) : (
            <table className="w-full border-collapse text-left text-sm">
              <thead className="sticky top-0 z-10 border-b border-border bg-muted/40 text-xs uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 font-medium">Topic</th>
                  <th className="px-4 py-2.5 font-medium">Potential Customer</th>
                  <th className="px-4 py-2.5 font-medium">US/UK/IN/CN</th>
                  <th className="px-4 py-2.5 font-medium">Price List</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {items.map((opp) => (
                  <tr
                    key={opp.id ?? opp.topic}
                    data-testid={`picker-opportunity-${opp.id ?? "unknown"}`}
                    onClick={() => handleSelect(opp)}
                    className="cursor-pointer transition-colors hover:bg-muted/35"
                  >
                    <td className="px-4 py-3 font-bold text-foreground">
                      {opp.topic ?? "(No topic)"}
                    </td>
                    <td className="px-4 py-3 text-foreground">
                      {opp.potentialCustomer ?? "—"}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-muted-foreground">
                      {opp.usukin ?? "—"}
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">
                      {opp.priceList ?? "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>

        {pages > 1 && (
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>
              {(page - 1) * PICKER_PAGE_SIZE + 1}–{Math.min(page * PICKER_PAGE_SIZE, total)} of {total.toLocaleString()} open opportunities
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                aria-label="Previous page"
                className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-sm border border-border bg-card hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
              </button>
              <span className="font-mono tabular-nums px-1">
                Page {page} / {pages}
              </span>
              <button
                type="button"
                disabled={page >= pages}
                onClick={() => setPage((p) => Math.min(pages, p + 1))}
                aria-label="Next page"
                className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-sm border border-border bg-card hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40"
              >
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
