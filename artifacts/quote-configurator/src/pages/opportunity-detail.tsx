import { useState } from "react";
import { Link, useLocation, useParams } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowLeft, FileCheck2, FilePlus2 } from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import {
  formatOpportunityValue,
  getOpportunity,
  OPPORTUNITIES_QUERY_KEY,
  OPPORTUNITY_COLUMNS,
  PROPOSAL_PRICE_LIST_LABEL,
  startProposalFromOpportunity,
  type Opportunity,
  type OpportunityFieldKey,
} from "@/lib/opportunities-api";
import {
  getProposal,
  listProposals,
  PROPOSALS_QUERY_KEY,
  type ProposalStatus,
  type ProposalSummary,
} from "@/lib/proposals-api";
import { resumeDraftProposal } from "@/lib/proposal-draft-session";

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

function formatCurrency(amount: number, currency: string): string {
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency}`;
  }
}

const readonlyFieldClass =
  "w-full rounded-sm border border-input bg-muted/35 px-2.5 py-1.5 text-sm text-foreground";

function ReadOnlyField({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <label className="mb-1 block text-xs font-medium text-foreground">{label}</label>
      <input readOnly value={value || "—"} className={`${readonlyFieldClass} ${value ? "" : "text-muted-foreground/60"}`} />
    </div>
  );
}

const OPPORTUNITY_FIELDS: OpportunityFieldKey[] = [
  "potentialCustomer",
  "emailAddress",
  "usukin",
  "currency",
  "priceList",
  "rating",
  "probability",
  "status",
  "statusReason",
  "owner",
  "sellingEntity",
];

const CONTACT_FIELDS: OpportunityFieldKey[] = [
  "contact",
  "contactEmail",
  "contactMobile",
  "contactHomePhone",
];

const REVENUE_AND_TERMS_FIELDS: OpportunityFieldKey[] = [
  "estRevenue",
  "estCloseDate",
  "actualRevenue",
  "actualCloseDate",
  "accountNum",
  "salesGroup",
  "deliveryTerm",
  "paymentTerm",
  "modeOfDelivery",
  "methodOfPayment",
  "createdOn",
  "modifiedOn",
  "modifiedBy",
];

export default function OpportunityDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id ? decodeURIComponent(params.id) : "";
  const [, navigate] = useLocation();
  const [resumingId, setResumingId] = useState<number | null>(null);
  const [resumeError, setResumeError] = useState<string | null>(null);

  const oppQuery = useQuery({
    queryKey: [...OPPORTUNITIES_QUERY_KEY, "detail", id],
    queryFn: () => getOpportunity(id),
    enabled: Boolean(id),
  });

  const proposalsQuery = useQuery({
    queryKey: [...PROPOSALS_QUERY_KEY, "by-opportunity", id],
    queryFn: () => listProposals({ opportunityId: id }),
    enabled: Boolean(id),
  });

  const columnFor = (key: OpportunityFieldKey) => OPPORTUNITY_COLUMNS.find((c) => c.key === key)!;

  function handleCreateProposal(opportunity: Opportunity) {
    const oppId = opportunity.id ?? id;
    navigate(startProposalFromOpportunity(opportunity, oppId ? `/opportunities/${encodeURIComponent(oppId)}` : "/opportunities"));
    window.scrollTo(0, 0);
  }

  async function handleOpenProposal(proposal: ProposalSummary) {
    if (!/^DRAFT-/i.test(proposal.proposalNumber)) {
      navigate(`/proposals/${proposal.id}`);
      return;
    }
    setResumingId(proposal.id);
    setResumeError(null);
    try {
      const detail = await getProposal(proposal.id);
      const target = resumeDraftProposal(detail, id ? `/opportunities/${encodeURIComponent(id)}` : `/proposals/${proposal.id}`);
      navigate(target);
      window.scrollTo(0, 0);
    } catch (err) {
      setResumeError(err instanceof Error ? err.message : "Could not resume draft proposal.");
    } finally {
      setResumingId(null);
    }
  }

  if (oppQuery.isLoading) {
    return (
      <div className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-5">
        <Skeleton className="h-5 w-40" />
        <Skeleton className="h-10 w-2/3" />
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="lg:col-span-2 space-y-4">
            <Skeleton className="h-72 w-full" />
            <Skeleton className="h-44 w-full" />
          </div>
          <Skeleton className="h-72 w-full" />
        </div>
      </div>
    );
  }

  if (oppQuery.isError || !oppQuery.data) {
    return (
      <div className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-8">
        <Link href="/opportunities" className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to Opportunities
        </Link>
        <div role="alert" className="mt-6 rounded-md border border-destructive/30 bg-card p-8 text-center">
          <AlertTriangle className="h-6 w-6 mx-auto text-destructive mb-2" />
          <p className="font-semibold">Opportunity not found</p>
          <p className="text-sm text-muted-foreground mt-1">
            {(oppQuery.error as Error)?.message ?? "It may have been closed, or the server was unavailable."}
          </p>
          <button
            type="button"
            data-testid="button-retry-opportunity"
            onClick={() => oppQuery.refetch()}
            className="mt-4 text-sm px-3 py-1.5 border border-border rounded-sm hover:bg-muted cursor-pointer"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  const opp = oppQuery.data;
  const associatedProposals = proposalsQuery.data?.items ?? [];
  const targetPriceList = opp.proposalPriceList ? PROPOSAL_PRICE_LIST_LABEL[opp.proposalPriceList] : null;

  return (
    <div className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-6 sm:py-8">
      <div className="mb-4">
        <Link
          href="/opportunities"
          data-testid="link-back-opportunities"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft aria-hidden="true" className="h-3.5 w-3.5" /> Back to Opportunities
        </Link>
      </div>

      {/* Header matching Proposal Detail */}
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 data-testid="text-opportunity-topic" className="text-2xl sm:text-3xl font-bold tracking-tight">
              {opp.topic ?? "(No topic)"}
            </h1>
            {opp.status && (
              <span className="inline-flex items-center rounded-sm border border-blue-500/30 bg-blue-500/10 px-2 py-0.5 text-xs font-medium text-blue-700">
                {opp.status}
              </span>
            )}
          </div>
          <p className="mt-1 text-sm text-muted-foreground">
            {[opp.potentialCustomer, targetPriceList ? `Proposal Price List: ${targetPriceList}` : "Proposal Price List not recognised", opp.usukin]
              .filter(Boolean)
              .join(" · ")}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            data-testid={`button-create-proposal-${opp.id ?? "unknown"}`}
            onClick={() => handleCreateProposal(opp)}
            title={targetPriceList ? `Create a proposal on the ${targetPriceList} price list` : "Create a proposal"}
            className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-sm bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <FilePlus2 aria-hidden="true" className="h-4 w-4" />
            Create Proposal
          </button>
        </div>
      </header>

      {/* Main 2-column layout matching Proposal Detail */}
      <div className="mt-6 grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        <div className="lg:col-span-2 space-y-6">
          {/* Opportunity & Customer Details */}
          <section className="rounded-md border border-border bg-card p-5">
            <h2 className="text-base font-semibold">Opportunity &amp; Customer Details</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {OPPORTUNITY_FIELDS.map((key) => {
                const col = columnFor(key);
                return <ReadOnlyField key={key} label={col.label} value={formatOpportunityValue(col, opp)} />;
              })}
              <ReadOnlyField label="Country" value={opp.country} />
            </div>
          </section>

          {/* Contact Details */}
          <section className="rounded-md border border-border bg-card p-5">
            <h2 className="text-base font-semibold">Contact Details</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {CONTACT_FIELDS.map((key) => {
                const col = columnFor(key);
                return <ReadOnlyField key={key} label={col.label} value={formatOpportunityValue(col, opp)} />;
              })}
            </div>
          </section>

          {/* Revenue, Account Terms & Record */}
          <section className="rounded-md border border-border bg-card p-5">
            <h2 className="text-base font-semibold">Revenue &amp; Account Terms</h2>
            <div className="mt-4 grid gap-4 sm:grid-cols-2">
              {REVENUE_AND_TERMS_FIELDS.map((key) => {
                const col = columnFor(key);
                return <ReadOnlyField key={key} label={col.label} value={formatOpportunityValue(col, opp)} />;
              })}
            </div>
          </section>
        </div>

        {/* Right column: Associated Proposals (multiple, any status including Draft) */}
        <div className="space-y-6">
          <section
            aria-label="Associated proposals"
            data-testid="opportunity-proposals-section"
            className="rounded-md border border-border bg-card p-5"
          >
            <div className="flex items-center gap-2">
              <FileCheck2 aria-hidden="true" className="h-4 w-4 text-accent" />
              <h2 className="text-base font-semibold">
                Proposals ({associatedProposals.length})
              </h2>
            </div>

            {resumeError && (
              <p role="alert" className="mt-3 rounded-sm border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
                {resumeError}
              </p>
            )}

            {proposalsQuery.isLoading ? (
              <div className="mt-4 space-y-2.5">
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
              </div>
            ) : proposalsQuery.isError ? (
              <div role="alert" className="mt-4 text-xs text-destructive">
                Could not load associated proposals.
                <button type="button" onClick={() => proposalsQuery.refetch()} className="ml-2 underline cursor-pointer">
                  Retry
                </button>
              </div>
            ) : associatedProposals.length === 0 ? (
              <div className="mt-4 rounded-sm border border-dashed border-border bg-muted/20 px-4 py-6 text-center">
                <p className="text-xs text-muted-foreground">
                  No proposals created for this opportunity yet. Click <strong>Create Proposal</strong> to start a new Draft.
                </p>
              </div>
            ) : (
              <ul className="mt-4 divide-y divide-border rounded-sm border border-border">
                {associatedProposals.map((proposal) => {
                  const isDraft = proposal.status === "draft";
                  const busy = resumingId === proposal.id;
                  return (
                    <li key={proposal.id}>
                      <button
                        type="button"
                        disabled={busy}
                        data-testid={`opportunity-proposal-${proposal.id}`}
                        onClick={() => void handleOpenProposal(proposal)}
                        className="w-full cursor-pointer px-3.5 py-3 text-left transition-colors hover:bg-muted/35 disabled:opacity-60"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-xs font-semibold text-foreground">
                            {proposal.proposalNumber}
                          </span>
                          <span className={`inline-flex items-center rounded-sm border px-1.5 py-0.5 text-[10.5px] font-medium ${STATUS_BADGE[proposal.status] ?? STATUS_BADGE.draft}`}>
                            {STATUS_LABELS[proposal.status] ?? proposal.status}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                          <span>
                            {isDraft ? "Resume draft" : `Rev ${proposal.revisionId}`} · {proposal.lineCount} {proposal.lineCount === 1 ? "line" : "lines"} · {proposal.quoteDate}
                          </span>
                          {proposal.totals.length > 0 && (
                            <span className="font-mono font-semibold text-foreground tabular-nums">
                              {formatCurrency(proposal.totals[0]!.net, proposal.totals[0]!.currency)}
                            </span>
                          )}
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
