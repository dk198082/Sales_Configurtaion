import { useMemo, useState } from "react";
import { AlertTriangle, Eye, Search } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { ApiError, getPart, type PartDetail } from "@workspace/api-client-react";
import { QuoteStepLayout } from "@/components/quote-step-layout";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import { useWorkingAs } from "@/hooks/use-working-as";
import { useQuoteDraft } from "@/hooks/quote-draft-context";
import type { QuoteItem } from "@/lib/quote-items";
import {
  getProposal,
  formatProposalScope,
  listProposals,
  PROPOSALS_QUERY_KEY,
  type ProposalDetail,
  type ProposalStatus,
  type ProposalSummary,
} from "@/lib/proposals-api";
import {
  isTemplateService,
  quoteItemsFromTemplate,
  templateLinesFromQuote,
} from "@/lib/quote-templates";

const STATUS_LABELS: Record<ProposalStatus, string> = {
  draft: "Draft",
  sent: "Active",
  accepted: "Accepted",
  ordered: "Ordered",
  archived: "Archived",
};

const STATUS_BADGE: Record<ProposalStatus, string> = {
  draft: "border-slate-400/40 bg-slate-500/10 text-slate-700",
  sent: "border-amber-500/30 bg-amber-500/10 text-amber-700",
  accepted: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700",
  ordered: "border-teal-600/35 bg-teal-600/10 text-teal-800",
  archived: "border-border bg-muted text-muted-foreground",
};

function proposalCounts(p: ProposalSummary) {
  return formatProposalScope(p);
}

async function loadParts(itemNumbers: string[]) {
  const parts: Record<string, PartDetail | null> = {};
  await Promise.all(
    itemNumbers.map(async (itemNumber) => {
      try {
        parts[itemNumber] = await getPart(itemNumber);
      } catch (error) {
        if (error instanceof ApiError && error.status === 404) parts[itemNumber] = null;
        else throw error;
      }
    }),
  );
  return parts;
}

function PreviousProposalPreview({
  proposal,
  busy,
  adding,
  addError,
  onOpen,
  onAdd,
}: {
  proposal: ProposalSummary;
  busy: boolean;
  adding: boolean;
  addError: string | null;
  onOpen: () => void;
  onAdd: (proposal: ProposalSummary) => void;
}) {
  const [open, setOpen] = useState(false);
  const detailQuery = useQuery({
    queryKey: [...PROPOSALS_QUERY_KEY, "previous-preview", proposal.id],
    queryFn: () => getProposal(proposal.id),
    enabled: open,
  });

  const lines = detailQuery.data?.items ?? [];

  return (
    <>
      <button
        type="button"
        data-testid={`button-preview-previous-proposal-${proposal.id}`}
        disabled={busy}
        onClick={(e) => {
          e.stopPropagation();
          onOpen();
          setOpen(true);
        }}
        className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-sm border border-border bg-card px-2.5 text-xs font-medium text-foreground hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Eye aria-hidden="true" className="h-3.5 w-3.5" />
        View line details
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-3xl max-h-[85vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="flex flex-wrap items-center gap-2 font-mono text-base">
              <span>{proposal.proposalNumber}</span>
              <span className="inline-flex items-center rounded-sm border border-border bg-muted px-1.5 py-0.5 text-[10px] font-medium text-muted-foreground">
                Rev {proposal.revisionId}
              </span>
              <span
                className={`inline-flex items-center rounded-sm border px-1.5 py-0.5 font-sans text-[11px] font-medium ${STATUS_BADGE[proposal.status] ?? STATUS_BADGE.draft}`}
              >
                {STATUS_LABELS[proposal.status] ?? proposal.status}
              </span>
            </DialogTitle>
            <DialogDescription>
              {proposal.customerCompany} · {proposal.priceListLabel} · {proposal.quoteDate}
            </DialogDescription>
          </DialogHeader>

          {addError && (
            <p role="alert" className="text-sm text-destructive">
              {addError}
            </p>
          )}

          <div className="flex-1 min-h-0 overflow-auto rounded-md border border-border bg-card">
            {detailQuery.isLoading ? (
              <div className="p-4 space-y-2.5">
                {Array.from({ length: 4 }, (_, i) => (
                  <Skeleton key={i} className="h-9 w-full" />
                ))}
              </div>
            ) : detailQuery.isError ? (
              <div role="alert" className="p-6 text-center text-sm text-destructive">
                <p>Could not load line details for this proposal.</p>
                <button
                  type="button"
                  onClick={() => detailQuery.refetch()}
                  className="mt-3 cursor-pointer rounded-sm border border-border px-3 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
                >
                  Retry
                </button>
              </div>
            ) : lines.length === 0 ? (
              <p className="p-6 text-center text-sm text-muted-foreground">
                This proposal has no line items.
              </p>
            ) : (
              <table className="w-full border-collapse text-left text-xs">
                <thead className="sticky top-0 border-b border-border bg-muted/40 uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-medium">Part #</th>
                    <th className="px-3 py-2 font-medium">Description</th>
                    <th className="px-3 py-2 font-medium">Configuration</th>
                    <th className="px-3 py-2 font-medium">Group</th>
                    <th className="px-3 py-2 text-right font-medium">Qty</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {lines.map((line, index) => (
                    <tr key={`${line.itemNumber}-${line.configurationCode ?? ""}-${index}`}>
                      <td className="px-3 py-2 font-mono font-semibold whitespace-nowrap">
                        {line.itemNumber}
                      </td>
                      <td className="px-3 py-2 text-foreground">{line.description ?? "—"}</td>
                      <td className="px-3 py-2 font-mono text-muted-foreground">
                        {line.configurationCode
                          ? `${line.configurationCode}${line.configurationName ? ` — ${line.configurationName}` : ""}`
                          : "—"}
                      </td>
                      <td className="px-3 py-2 text-muted-foreground whitespace-nowrap">
                        {line.systemNumber != null ? `System ${line.systemNumber}` : "Standalone"}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {line.quantity}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <DialogFooter className="gap-2">
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="h-9 cursor-pointer rounded-sm border border-border bg-card px-4 text-xs font-medium hover:bg-muted"
            >
              Close
            </button>
            <button
              type="button"
              disabled={busy || detailQuery.isLoading || detailQuery.isError || lines.length === 0}
              onClick={() => onAdd(proposal)}
              className="h-9 cursor-pointer rounded-sm bg-primary px-4 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {adding ? "Adding lines…" : "Add Lines to Proposal"}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export function QuotePreviousProposalSelectStep({
  priceList,
  storageError,
  onLoaded,
}: {
  priceList: string;
  storageError: boolean;
  onLoaded: (proposal: ProposalDetail, items: QuoteItem[]) => void;
}) {
  const { user, canSeeAll: isAdmin } = useWorkingAs();
  const { quote, priceListId } = useQuoteDraft();
  const salesOwner = !isAdmin && user ? user.name.trim() : undefined;

  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const proposalsQuery = useQuery({
    queryKey: [...PROPOSALS_QUERY_KEY, "previous-picker", salesOwner ?? "all"],
    queryFn: () => listProposals({ preparedBy: salesOwner }),
    enabled: Boolean(priceListId) && (isAdmin || Boolean(salesOwner)),
  });

  const filteredProposals = useMemo(() => {
    const items = proposalsQuery.data?.items ?? [];
    const term = search.trim().toLowerCase();
    if (!term) return items;
    return items.filter((p) =>
      [
        p.proposalNumber,
        p.customerCompany,
        p.endUser,
        p.preparedBy,
        p.priceListLabel,
        STATUS_LABELS[p.status] ?? p.status,
        p.quoteDate,
      ].some((v) => String(v ?? "").toLowerCase().includes(term)),
    );
  }, [proposalsQuery.data, search]);

  async function choose(proposal: ProposalSummary) {
    if (loading !== null) return;
    setLoading(proposal.id);
    setError(null);
    try {
      const detail = await getProposal(proposal.id);
      if (!detail.items || detail.items.length === 0) {
        throw new Error(
          "This proposal has no line items to add. Your current proposal has not changed.",
        );
      }
      const templateLines = templateLinesFromQuote(detail.items);
      const itemNumbers = [
        ...new Set(
          templateLines
            .map((line) => line.itemNumber)
            .filter((itemNumber) => !isTemplateService(itemNumber)),
        ),
      ];
      const items = quoteItemsFromTemplate(templateLines, await loadParts(itemNumbers));
      if (!quote.addTemplate(items)) {
        throw new Error(
          "The lines could not be added to your proposal. Your proposal has not changed. Please check browser storage and try again.",
        );
      }
      onLoaded(detail, items);
    } catch (failure) {
      setError(
        failure instanceof Error && !(failure instanceof ApiError)
          ? failure.message
          : "The previous proposal could not be loaded. Your proposal has not changed. Please try again.",
      );
      setLoading(null);
    }
  }

  return (
    <QuoteStepLayout
      step={1}
      title="Select From Previous Proposal"
      backHref="/quote/source"
      context={[{ label: "Price List", value: priceList, testId: "text-quote-pricelist" }]}
      storageError={storageError}
    >
      <div className="mt-6 relative max-w-md">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
        />
        <input
          type="search"
          data-testid="input-search-previous-proposals"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search by proposal #, customer, status, or date…"
          className="h-9 w-full rounded-sm border border-input bg-card pl-9 pr-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      </div>

      {error && (
        <p role="alert" data-testid="status-previous-proposal-load-error" className="mt-5 text-sm text-destructive">
          {error}
        </p>
      )}

      {proposalsQuery.isLoading ? (
        <div className="mt-6 space-y-2.5">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-14 w-full" />
          ))}
        </div>
      ) : proposalsQuery.isError ? (
        <div role="alert" className="mt-6 p-5 rounded-md border border-destructive/40 bg-card">
          <p className="flex items-center gap-2 text-destructive">
            <AlertTriangle className="h-4 w-4" /> Could not load previous proposals.
          </p>
          <button
            type="button"
            onClick={() => proposalsQuery.refetch()}
            className="mt-3 cursor-pointer px-3 py-2 border border-border rounded-sm hover:bg-muted text-xs font-medium"
          >
            Retry
          </button>
        </div>
      ) : filteredProposals.length === 0 ? (
        <p
          data-testid="status-no-previous-proposals"
          className="mt-6 p-6 rounded-md border border-border bg-card text-sm text-muted-foreground"
        >
          {search.trim()
            ? `No previous proposals match "${search.trim()}".`
            : salesOwner
              ? `No previous proposals found for ${salesOwner}.`
              : "No previous proposals found."}
        </p>
      ) : (
        <ul className="mt-6 rounded-md border border-border bg-card divide-y divide-border overflow-hidden">
          {filteredProposals.map((proposal) => (
            <li
              key={proposal.id}
              className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-muted/25"
            >
              <div className="min-w-0 flex-1 grid grid-cols-1 md:grid-cols-[minmax(285px,1.3fr)_minmax(180px,1.15fr)_minmax(170px,0.9fr)_90px] items-center gap-x-4 gap-y-1">
                <span className="flex items-center gap-2 min-w-0">
                  <span className="font-mono text-[13px] font-bold text-foreground truncate">
                    {proposal.proposalNumber}
                  </span>
                  <span className="inline-flex shrink-0 items-center rounded-sm border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
                    Rev {proposal.revisionId}
                  </span>
                  <span
                    className={`inline-flex shrink-0 items-center rounded-sm border px-1.5 py-0.5 text-[11px] font-medium ${STATUS_BADGE[proposal.status] ?? STATUS_BADGE.draft}`}
                  >
                    {STATUS_LABELS[proposal.status] ?? proposal.status}
                  </span>
                </span>

                <span className="min-w-0">
                  <span className="block text-[13px] font-medium text-foreground truncate" title={proposal.customerCompany}>
                    {proposal.customerCompany}
                  </span>
                  {proposal.endUser && (
                    <span className="block text-[11px] text-muted-foreground truncate">
                      End user: {proposal.endUser}
                    </span>
                  )}
                </span>

                <span className="min-w-0 text-xs text-muted-foreground">
                  <span className="block truncate">{proposalCounts(proposal)}</span>
                  <span className="block text-[11px] truncate">{proposal.priceListLabel}</span>
                </span>

                <span className="font-mono text-xs text-muted-foreground tabular-nums whitespace-nowrap">
                  {proposal.quoteDate}
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <PreviousProposalPreview
                  proposal={proposal}
                  busy={loading !== null}
                  adding={loading === proposal.id}
                  addError={error}
                  onOpen={() => setError(null)}
                  onAdd={choose}
                />
                <button
                  type="button"
                  data-testid={`option-previous-proposal-${proposal.id}`}
                  disabled={loading !== null}
                  onClick={() => choose(proposal)}
                  className="inline-flex h-8 shrink-0 cursor-pointer items-center justify-center rounded-sm bg-primary px-3.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-wait disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  {loading === proposal.id ? "Adding…" : "Add to Proposal"}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </QuoteStepLayout>
  );
}
