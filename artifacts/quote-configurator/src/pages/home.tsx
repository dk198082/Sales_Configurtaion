import { useMemo, useState } from "react";
import { Link, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowRight, CheckCircle2, Database, Eye, FileCheck2, FilePlus2, FileSpreadsheet, Files, PackageCheck,
} from "lucide-react";
import {
  getGetCatalogSummaryQueryKey, useGetCatalogSummary, useListTemplates,
} from "@workspace/api-client-react";
import {
  getOpportunitySummary, OPPORTUNITIES_QUERY_KEY,
} from "@/lib/opportunities-api";
import {
  formatProposalScope, getProposal, listProposals, PROPOSALS_QUERY_KEY,
  type ProposalDetail, type ProposalStatus,
} from "@/lib/proposals-api";
import { PRICE_LIST_REGION } from "@/lib/quote-items";
import { buildQuoteDocument } from "@/lib/quote-document";
import { QuoteDocument } from "@/components/quote-document";
import { QuoteDocumentViewer } from "@/components/quote-document-generator";
import { proposalPdfBaseName } from "@/lib/quote-document-pdf";
import { useWorkingAs } from "@/hooks/use-working-as";
import { Skeleton } from "@/components/ui/skeleton";
import { OpportunityPickerDialog } from "@/components/opportunity-picker-dialog";
import { HomeEtoDashboard } from "@/components/eto/home-eto-dashboard";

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

export default function HomePage() {
  const [, navigate] = useLocation();
  const { user, canSeeAll: isAdmin } = useWorkingAs();
  const salesOwner = !isAdmin && user ? user.name.trim() : null;
  const [pickerOpen, setPickerOpen] = useState(false);
  const [viewing, setViewing] = useState<ProposalDetail | null>(null);
  const [loadingId, setLoadingId] = useState<number | null>(null);
  const [viewError, setViewError] = useState<string | null>(null);

  const opportunitiesSummary = useQuery({
    queryKey: [...OPPORTUNITIES_QUERY_KEY, "summary", salesOwner ?? "all"],
    queryFn: () => getOpportunitySummary(salesOwner && user ? { name: user.name, email: (user as { email?: string | null }).email ?? null } : null),
    staleTime: 60_000,
  });
  const proposalsQuery = useQuery({
    queryKey: [...PROPOSALS_QUERY_KEY, "home"],
    queryFn: () => listProposals(),
  });
  const catalogSummary = useGetCatalogSummary({
    query: { queryKey: getGetCatalogSummaryQueryKey(), staleTime: 300_000 },
  });
  const templatesQuery = useListTemplates(user ? { userId: user.id } : undefined);

  const allProposals = proposalsQuery.data?.items ?? [];
  const proposals = useMemo(() => {
    if (!salesOwner) return allProposals;
    const ownerLower = salesOwner.toLowerCase();
    return allProposals.filter(
      (p) =>
        (p.preparedBy ?? "").trim().toLowerCase() === ownerLower ||
        (user?.id != null && p.createdByUserId === user.id),
    );
  }, [allProposals, salesOwner, user?.id]);
  const recentProposals = useMemo(
    () => proposals.filter((p) => p.status !== "draft").slice(0, 6),
    [proposals],
  );
  const recentDrafts = useMemo(
    () => proposals.filter((p) => p.status === "draft").slice(0, 6),
    [proposals],
  );

  const statusCounts = useMemo(() => {
    const counts = { draft: 0, sent: 0, accepted: 0, ordered: 0, archived: 0 };
    for (const p of proposals) {
      if (p.status in counts) counts[p.status as ProposalStatus]++;
    }
    return counts;
  }, [proposals]);

  const viewingModel = useMemo(() => {
    if (!viewing) return null;
    const region = PRICE_LIST_REGION[viewing.priceListId];
    return buildQuoteDocument(viewing.items, viewing.layout, region, {
      includeOptional: viewing.details.includeOptional,
    });
  }, [viewing]);

  async function openProposal(id: number) {
    setLoadingId(id);
    setViewError(null);
    try {
      const detail = await getProposal(id);
      setViewing(detail);
    } catch (err) {
      setViewError(err instanceof Error ? err.message : "Could not load proposal.");
    } finally {
      setLoadingId(null);
    }
  }

  const todayLabel = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(new Date());

  const openProposalsCount = statusCounts.draft + statusCounts.sent;
  const oppSum = opportunitiesSummary.data;

  const kpis = [
    {
      label: isAdmin ? "Open Opportunities" : "My Open Opportunities",
      value: opportunitiesSummary.isLoading ? null : (oppSum?.total ?? 0).toLocaleString(),
      href: "/opportunities",
      icon: FileSpreadsheet,
      testId: "kpi-opportunities",
    },
    {
      label: isAdmin ? "Open Proposals" : "My Open Proposals",
      value: proposalsQuery.isLoading ? null : String(openProposalsCount),
      href: "/proposals",
      icon: FileCheck2,
      testId: "kpi-proposals",
    },
    {
      label: isAdmin ? "Proposals Accepted" : "My Proposals Accepted",
      value: proposalsQuery.isLoading ? null : String(statusCounts.accepted),
      subtitle: "Ready to map",
      href: "/proposals?status=accepted",
      icon: CheckCircle2,
      testId: "kpi-proposals-accepted",
    },
    {
      label: "Proposal Ordered",
      value: proposalsQuery.isLoading ? null : String(statusCounts.ordered),
      href: "/proposals?status=ordered",
      icon: PackageCheck,
      testId: "kpi-proposals-ordered",
    },
    {
      label: "Price List Items",
      value: catalogSummary.isLoading ? null : (catalogSummary.data?.totalParts ?? 0).toLocaleString(),
      href: "/database",
      icon: Database,
      testId: "kpi-catalog",
    },
    {
      label: isAdmin ? "Templates" : "My Templates",
      value: templatesQuery.isLoading ? null : String(templatesQuery.data?.length ?? 0),
      href: "/templates",
      icon: Files,
      testId: "kpi-templates",
    },
  ];

  const renderProposalRow = (proposal: (typeof proposals)[number]) => {
    const scopeLabel = formatProposalScope(proposal);
    return (
      <li
        key={proposal.id}
        onClick={() => navigate(`/proposals/${proposal.id}`)}
        className="grid grid-cols-1 md:grid-cols-[minmax(300px,1.35fr)_minmax(190px,1.2fr)_minmax(160px,0.9fr)_92px_auto] items-center gap-x-4 gap-y-1.5 px-5 py-3.5 cursor-pointer hover:bg-muted/25 transition-colors"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Link
            href={`/proposals/${proposal.id}`}
            onClick={(e) => e.stopPropagation()}
            className="font-mono text-[13px] font-semibold hover:text-primary hover:underline cursor-pointer truncate"
          >
            {proposal.proposalNumber}
          </Link>
          <span className="inline-flex shrink-0 items-center rounded-sm border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground">
            Rev {proposal.revisionId}
          </span>
          <span className={`inline-flex shrink-0 items-center rounded-sm border px-1.5 py-0.5 text-[11px] font-medium ${STATUS_BADGE[proposal.status] ?? STATUS_BADGE.draft}`}>
            {STATUS_LABELS[proposal.status] ?? proposal.status}
          </span>
        </div>

        <div className="min-w-0">
          <p className="text-[13px] font-medium text-foreground truncate" title={proposal.customerCompany}>
            {proposal.customerCompany}
          </p>
          {(proposal.endUser || proposal.preparedBy) && (
            <p className="text-[11px] text-muted-foreground truncate">
              {proposal.endUser ? `End user: ${proposal.endUser}` : ""}
              {proposal.endUser && proposal.preparedBy ? " · " : ""}
              {proposal.preparedBy ? `Prepared by ${proposal.preparedBy}` : ""}
            </p>
          )}
        </div>

        <div className="min-w-0 text-xs text-muted-foreground">
          <p className="truncate">{proposal.priceListLabel}</p>
          <p className="truncate text-[11px]">{scopeLabel}</p>
        </div>

        <div className="font-mono text-xs text-muted-foreground tabular-nums whitespace-nowrap">
          {proposal.quoteDate}
        </div>

        <div className="flex items-center justify-end gap-3 shrink-0">
          {proposal.totals.length > 0 && (
            <div className="text-right font-mono text-[13px] font-semibold tabular-nums whitespace-nowrap">
              {proposal.totals.map((entry) => (
                <div key={entry.currency}>{formatCurrency(entry.net, entry.currency)}</div>
              ))}
            </div>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              void openProposal(proposal.id);
            }}
            disabled={loadingId === proposal.id}
            className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-sm border border-border bg-card px-2.5 text-xs font-medium hover:bg-muted disabled:opacity-50"
          >
            <Eye aria-hidden="true" className="h-3.5 w-3.5" />
            {loadingId === proposal.id ? "Opening…" : "View"}
          </button>
        </div>
      </li>
    );
  };

  return (
    <div className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-6 sm:py-8">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.16em] text-muted-foreground">
            {todayLabel}
          </p>
          <h1 data-testid="home-greeting" className="mt-1.5 text-2xl sm:text-3xl font-bold tracking-tight">
            {user ? `Welcome back, ${user.name}` : "Welcome to Sales Configurator"}
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            data-testid="button-home-new-proposal"
            onClick={() => setPickerOpen(true)}
            className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-sm bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <FilePlus2 aria-hidden="true" className="h-4 w-4" />
            New Proposal
          </button>
        </div>
      </header>

      {/* KPI cards */}
      <section aria-label="Workspace overview" className="mt-6 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-3 sm:gap-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <Link
              key={kpi.label}
              href={kpi.href}
              data-testid={kpi.testId}
              className="group rounded-md border border-border bg-card p-5 transition-colors hover:border-primary/50 hover:shadow-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{kpi.label}</span>
                <Icon aria-hidden="true" className="h-4 w-4 text-muted-foreground group-hover:text-sidebar-primary transition-colors" />
              </div>
              <div className="mt-2.5 text-2xl font-bold tracking-tight tabular-nums">
                {kpi.value === null ? <Skeleton className="h-8 w-16" /> : kpi.value}
              </div>
              {"subtitle" in kpi && kpi.subtitle && (
                <p className="mt-1 text-[11px] text-emerald-700 font-medium">{kpi.subtitle}</p>
              )}
            </Link>
          );
        })}
      </section>

      {viewError && (
        <div role="alert" className="mt-4 rounded-sm border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          {viewError}
        </div>
      )}

      {/* Main dashboard */}
      <div className="mt-6 space-y-6">
          {/* Recent Proposals */}
          <section
            aria-label="Recent proposals"
            className="rounded-md border border-border bg-card"
          >
            <div className="flex items-center justify-between gap-4 border-b border-border px-5 py-4">
              <h2 className="text-base font-semibold">Recent Proposals</h2>
              <Link href="/proposals" className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline cursor-pointer">
                See all <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
              </Link>
            </div>

            {proposalsQuery.isLoading ? (
              <div className="p-5 space-y-3">
                {Array.from({ length: 3 }, (_, i) => <Skeleton key={i} className="h-12 w-full" />)}
              </div>
            ) : recentProposals.length === 0 ? (
              <div data-testid="home-recent-empty" className="px-6 py-10 text-center">
                <FileCheck2 aria-hidden="true" className="mx-auto h-8 w-8 text-muted-foreground/45" />
                <p className="mt-2.5 text-sm font-medium">No proposals generated yet</p>
                <p className="mt-1 text-xs text-muted-foreground max-w-sm mx-auto">
                  Open an Opportunity to create a new proposal and click Generate Proposal to save it here.
                </p>
                <Link
                  href="/opportunities"
                  className="mt-4 inline-flex h-9 items-center gap-2 rounded-sm bg-primary px-4 text-xs font-medium text-primary-foreground hover:bg-primary/90 cursor-pointer"
                >
                  Open Opportunities <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
                </Link>
              </div>
            ) : (
              <ul className="divide-y divide-border" data-testid="home-recent-proposals">
                {recentProposals.map(renderProposalRow)}
              </ul>
            )}
          </section>

          {/* Recent Drafts */}
          <section
            aria-label="Recent drafts"
            className="rounded-md border border-border bg-card"
          >
            <div className="flex items-center justify-between gap-4 border-b border-border px-5 py-4">
              <h2 className="text-base font-semibold">Recent Drafts</h2>
              <Link href="/proposals?status=draft" className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline cursor-pointer">
                See all <ArrowRight aria-hidden="true" className="h-3.5 w-3.5" />
              </Link>
            </div>

            {proposalsQuery.isLoading ? (
              <div className="p-5 space-y-3">
                {Array.from({ length: 2 }, (_, i) => <Skeleton key={i} className="h-12 w-full" />)}
              </div>
            ) : recentDrafts.length === 0 ? (
              <div data-testid="home-recent-drafts-empty" className="px-6 py-8 text-center">
                <p className="text-sm text-muted-foreground">No draft proposals right now.</p>
              </div>
            ) : (
              <ul className="divide-y divide-border" data-testid="home-recent-drafts">
                {recentDrafts.map(renderProposalRow)}
              </ul>
            )}
          </section>

          {/* ETO Requests: same cards as the ETO app's User Dashboard */}
          <HomeEtoDashboard />
      </div>

      {viewing && viewingModel && (
        <QuoteDocumentViewer
          title={`Proposal ${viewing.proposalNumber}`}
          documentTitle={proposalPdfBaseName(viewing.proposalNumber, viewing.revisionId, viewing.status === "accepted" || viewing.status === "ordered")}
          onClose={() => setViewing(null)}
        >
          <QuoteDocument model={viewingModel} details={viewing.details} priceListLabel={viewing.priceListLabel} accepted={viewing.status === "accepted" || viewing.status === "ordered"} revisionNumber={viewing.revisionId} />
          <style>{`@page { size: ${viewing.details.paperSize === "a4" ? "A4" : "letter"}; margin: 14mm 13mm 16mm;
            @bottom-left { content: "tiniusolsen.com"; color: #ff2f33; font: 7.5pt Inter, Arial, sans-serif; }
            @bottom-center { content: ${JSON.stringify(viewing.proposalNumber ? `Proposal ${viewing.proposalNumber}` : "Proposal")}; color: #4d5c57; font: 7.5pt Inter, Arial, sans-serif; }
            @bottom-right { content: "Page " counter(page) " of " counter(pages); color: #4d5c57; font: 7.5pt Inter, Arial, sans-serif; } }`}</style>
        </QuoteDocumentViewer>
      )}
      <OpportunityPickerDialog open={pickerOpen} onOpenChange={setPickerOpen} />
    </div>
  );
}
