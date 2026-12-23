import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { Eye, Search } from "lucide-react";
import { getSoftwarePackage, useListSoftwarePackages, type SoftwarePackage } from "@workspace/api-client-react";
import { alphabetizeTextOptions } from "@/lib/alphabetical-options";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { PriceCell } from "@/components/price";
import { QuotePartQuantityStatus } from "@/components/quote-part-quantity-status";
import { PRICE_LIST_REGION, type PriceListId, type QuoteItem, type QuoteSystemContext } from "@/lib/quote-items";
import {
  agentPricedPackageLines,
  buildSoftwarePackageItems,
  missingRecommendedSoftware,
  softwarePackageHeading,
  type SoftwarePackageLineAgentPricing,
} from "@/lib/quote-recommended-software";
import { applyQuoteLinePolicy } from "@/lib/quote-line-policy";
import { quoteDiscountLabel, quoteLinePricing } from "@/lib/quote-discounts";
import { money } from "@/lib/format";
import { isHorizonLibrary } from "@/lib/quote-libraries";
import { quoteItemSystemNumber } from "@/lib/quote-systems";
import { getActiveProposalSellingContext } from "@/lib/quote-selling-entity";
import { QuoteSoftwarePackageAgentDialog } from "@/components/quote-software-package-agent-dialog";
import type { useQuoteItems } from "@/hooks/use-quote-items";

function SoftwarePackageRow({
  pkg,
  priceListId,
  quote,
  systemContext,
  onRefresh,
}: {
  pkg: SoftwarePackage;
  priceListId: PriceListId;
  quote: ReturnType<typeof useQuoteItems>;
  systemContext?: QuoteSystemContext;
  onRefresh: () => void;
}) {
  const [, navigate] = useLocation();
  const [previewOpen, setPreviewOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendingAgentPackage, setPendingAgentPackage] = useState<{
    pkg: SoftwarePackage;
    linesToPrice: QuoteItem[];
    libraryLinesCount: number;
  } | null>(null);

  const region = PRICE_LIST_REGION[priceListId];
  let recommended: QuoteItem[] = [];
  let problem: string | null = null;
  try {
    recommended = buildSoftwarePackageItems(pkg, systemContext, null, quote.items)
      .map((item) => applyQuoteLinePolicy(item, quote.linePolicy, region));
  } catch (e) {
    problem = e instanceof Error ? e.message : "Package unavailable.";
  }
  const missing = missingRecommendedSoftware(quote.items, recommended);
  const complete = !problem && !missing.length;
  const historyReady = quote.libraryHistoryReady !== false;
  const heading = softwarePackageHeading(pkg);

  function savePackage(latest: SoftwarePackage, agentPricingByLineKey?: Record<string, SoftwarePackageLineAgentPricing>) {
    const saved = quote.addSoftwarePackage(latest, systemContext, null, agentPricingByLineKey);
    if (!saved) {
      throw new Error("Software package could not be saved. Your proposal has not changed. Check the error and retry.");
    }
    setPendingAgentPackage(null);
    setPreviewOpen(false);
    navigate("/quote/computer-system");
  }

  async function addPackage() {
    setError(null);
    setBusy(true);
    try {
      const latest = await getSoftwarePackage(pkg.id);
      if (latest.updatedAt !== pkg.updatedAt) {
        onRefresh();
        throw new Error("This package changed. Review its updated lines and try again.");
      }
      const { isAgent } = getActiveProposalSellingContext();
      if (isAgent) {
        const latestRecommended = buildSoftwarePackageItems(latest, systemContext, null, quote.items)
          .map((item) => applyQuoteLinePolicy(item, quote.linePolicy, region));
        const latestMissing = missingRecommendedSoftware(quote.items, latestRecommended);
        const linesToPrice = agentPricedPackageLines(latestMissing);
        if (linesToPrice.length > 0) {
          setPreviewOpen(false);
          setPendingAgentPackage({
            pkg: latest,
            linesToPrice,
            libraryLinesCount: latestMissing.length - linesToPrice.length,
          });
          return;
        }
      }
      savePackage(latest);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load this software package.");
      onRefresh();
    } finally {
      setBusy(false);
    }
  }

  function confirmAgentPackage(pricingByLineKey: Record<string, SoftwarePackageLineAgentPricing>) {
    if (!pendingAgentPackage) return;
    setError(null);
    setBusy(true);
    try {
      savePackage(pendingAgentPackage.pkg, pricingByLineKey);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Software package could not be saved.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <li
      data-testid={`recommended-package-${pkg.id}`}
      className="px-4 py-3 transition-colors hover:bg-muted/25"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1 grid grid-cols-1 sm:grid-cols-[minmax(240px,1.5fr)_minmax(140px,1fr)] items-center gap-x-4 gap-y-0.5">
          <span className="text-sm font-bold text-foreground truncate" title={heading}>
            {heading}
          </span>
          <span className="text-xs text-muted-foreground truncate">
            {pkg.lines.length} {pkg.lines.length === 1 ? "line" : "lines"}
            {problem && <span className="text-destructive"> · Unavailable</span>}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid={`button-preview-software-package-${pkg.id}`}
            disabled={busy}
            onClick={() => {
              setError(null);
              setPreviewOpen(true);
            }}
            className="inline-flex h-8 shrink-0 cursor-pointer items-center gap-1.5 rounded-sm border border-border bg-card px-2.5 text-xs font-medium text-foreground hover:bg-muted disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Eye aria-hidden="true" className="h-3.5 w-3.5" />
            View line details
          </button>
          <button
            type="button"
            data-testid="button-add-recommended-software"
            disabled={busy || complete || !!problem || !historyReady}
            onClick={() => { void addPackage(); }}
            className="inline-flex h-8 shrink-0 cursor-pointer items-center justify-center rounded-sm bg-primary px-3.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:cursor-default disabled:opacity-60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {busy ? "Adding…" : complete ? "Added to Proposal" : "Add to Proposal"}
          </button>
        </div>
      </div>

      {error && (
        <p role="alert" className="mt-2 text-xs text-destructive">
          {error}
        </p>
      )}
      {!historyReady && (
        <p role={quote.libraryCatalogError ? "alert" : "status"} className="mt-2 text-xs text-muted-foreground">
          {quote.libraryCatalogError ? (
            <>
              Could not load library history.{" "}
              <button type="button" className="cursor-pointer underline" onClick={() => quote.retryLibraryCatalog?.()}>
                Retry
              </button>
            </>
          ) : (
            "Loading library history…"
          )}
        </p>
      )}

      <Dialog open={previewOpen} onOpenChange={setPreviewOpen}>
        <DialogContent className="max-w-3xl max-h-[85vh] flex flex-col">
          <DialogHeader>
            <DialogTitle>{heading}</DialogTitle>
            <DialogDescription>
              Package line details. Viewing does not change your proposal.
            </DialogDescription>
          </DialogHeader>

          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}

          <div className="flex-1 min-h-0 overflow-auto rounded-md border border-border bg-card">
            {problem ? (
              <p role="alert" className="p-5 text-sm text-destructive">
                {problem}
              </p>
            ) : (
              <div className="divide-y divide-border">
                {recommended.map((item) => {
                  const existing = quote.items.find(
                    (line) =>
                      line.itemNumber === item.itemNumber &&
                      line.configurationCode === item.configurationCode &&
                      quoteItemSystemNumber(line) === null,
                  );
                  const display = existing
                    ? { ...item, discount: existing.discount, agencySalesPrice: existing.agencySalesPrice }
                    : item;
                  const pricing = quoteLinePricing(display, region);
                  return (
                    <div
                      key={`${item.itemNumber}:${item.configurationCode}`}
                      data-testid={`recommended-part-${item.itemNumber}`}
                      className="flex flex-wrap items-start justify-between gap-4 p-4"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold font-mono">
                          {item.itemNumber}
                          {item.configurationCode && ` / ${item.configurationCode}`}
                        </p>
                        <p className="mt-1 text-sm">{item.configurationName || item.description}</p>
                        <QuotePartQuantityStatus
                          items={quote.items}
                          itemNumber={item.itemNumber}
                          configurationCode={item.configurationCode}
                        />
                      </div>
                      <div className="text-right text-xs">
                        <p>
                          Qty {item.quantity} · <PriceCell prices={item.prices} region={region} showCurrencyCode={false} />
                        </p>
                        <p className={`mt-1 ${isHorizonLibrary(item) ? "font-semibold text-primary" : "text-muted-foreground"}`}>
                          {quoteDiscountLabel(display.discount, false)} discount{isHorizonLibrary(item) && " · Library"}
                        </p>
                        <p className="mt-1 font-semibold">
                          Net: {pricing.lineTotal === null ? "Unpriced" : money(pricing.lineTotal, pricing.currency)}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <DialogFooter className="gap-2">
            <button
              type="button"
              onClick={() => setPreviewOpen(false)}
              className="h-9 cursor-pointer rounded-sm border border-border bg-card px-4 text-xs font-medium hover:bg-muted"
            >
              Close
            </button>
            <button
              type="button"
              disabled={busy || complete || !!problem || !historyReady}
              onClick={() => { void addPackage(); }}
              className="h-9 cursor-pointer rounded-sm bg-primary px-4 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:cursor-default disabled:opacity-60"
            >
              {busy ? "Adding…" : complete ? "Added to Proposal" : "Add to Proposal"}
            </button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {pendingAgentPackage && (
        <QuoteSoftwarePackageAgentDialog
          pkg={pendingAgentPackage.pkg}
          linesToPrice={pendingAgentPackage.linesToPrice}
          libraryLinesCount={pendingAgentPackage.libraryLinesCount}
          priceListId={priceListId}
          busy={busy}
          error={error}
          onClose={() => {
            setPendingAgentPackage(null);
            setError(null);
          }}
          onConfirm={confirmAgentPackage}
        />
      )}
    </li>
  );
}

/** Both standalone paths list every System Type, without an SC1 filter. */
export function QuoteSoftwareOnlyPackages({
  priceListId,
  quote,
  systemContext,
}: {
  priceListId: PriceListId;
  quote: ReturnType<typeof useQuoteItems>;
  systemContext?: QuoteSystemContext;
}) {
  const [search, setSearch] = useState("");
  const packages = useListSoftwarePackages(undefined, {
    query: { staleTime: 0, refetchOnMount: "always", refetchOnWindowFocus: true, refetchInterval: 30_000 },
  });

  const filteredPackages = useMemo(() => {
    const list = alphabetizeTextOptions(packages.data ?? [], (pkg) => pkg.name);
    const term = search.trim().toLowerCase();
    if (!term) return list;
    return list.filter((pkg) =>
      [pkg.name, pkg.sc1, softwarePackageHeading(pkg)].some((v) => String(v ?? "").toLowerCase().includes(term)),
    );
  }, [packages.data, search]);

  if (packages.isLoading) {
    return <p role="status" className="mt-8 text-sm text-muted-foreground">Loading software packages…</p>;
  }
  if (packages.isError) {
    return (
      <p role="alert" className="mt-8 text-sm text-destructive">
        Could not load software packages.
        <button type="button" className="ml-2 cursor-pointer underline" onClick={() => { void packages.refetch(); }}>
          Retry
        </button>
      </p>
    );
  }
  if (!packages.data?.length) {
    return <p className="mt-8 text-sm text-muted-foreground">No software packages are configured.</p>;
  }

  return (
    <section aria-label="Software packages for all System Types" data-testid="software-only-packages" className="mt-6">
      <div className="relative max-w-md">
        <Search
          aria-hidden="true"
          className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
        />
        <input
          type="search"
          data-testid="input-search-software-packages"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search software packages by name or system type…"
          className="h-9 w-full rounded-sm border border-input bg-card pl-9 pr-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      </div>

      {filteredPackages.length === 0 ? (
        <p className="mt-6 rounded-md border border-border bg-card p-6 text-sm text-muted-foreground">
          No software packages match "{search.trim()}".
        </p>
      ) : (
        <ul className="mt-6 rounded-md border border-border bg-card divide-y divide-border overflow-hidden">
          {filteredPackages.map((pkg) => (
            <SoftwarePackageRow
              key={pkg.id}
              pkg={pkg}
              priceListId={priceListId}
              quote={quote}
              systemContext={systemContext}
              onRefresh={() => { void packages.refetch(); }}
            />
          ))}
        </ul>
      )}
    </section>
  );
}
