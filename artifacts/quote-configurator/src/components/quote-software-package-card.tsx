import { useState } from "react";
import { useLocation } from "wouter";
import { ChevronDown } from "lucide-react";
import { getSoftwarePackage, type SoftwarePackage } from "@workspace/api-client-react";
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
import type { useQuoteItems } from "@/hooks/use-quote-items";
import { isHorizonLibrary } from "@/lib/quote-libraries";
import { quoteItemSystemNumber } from "@/lib/quote-systems";
import { getActiveProposalSellingContext } from "@/lib/quote-selling-entity";
import { QuoteSoftwarePackageAgentDialog } from "@/components/quote-software-package-agent-dialog";

export function QuoteSoftwarePackageCard({ pkg, priceListId, quote, system, systemNumber, onRefresh, collapsible = false }: {
  pkg: SoftwarePackage; priceListId: PriceListId; quote: ReturnType<typeof useQuoteItems>;
  system?: QuoteSystemContext; systemNumber: number | null; onRefresh: () => void;
  collapsible?: boolean;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pendingAgentPackage, setPendingAgentPackage] = useState<{
    pkg: SoftwarePackage;
    linesToPrice: QuoteItem[];
    libraryLinesCount: number;
  } | null>(null);
  const [, navigate] = useLocation();
  const region = PRICE_LIST_REGION[priceListId];
  let recommended: QuoteItem[] = [];
  let problem: string | null = null;
  try {
    recommended = buildSoftwarePackageItems(pkg, system, systemNumber, quote.items)
      .map((item) => applyQuoteLinePolicy(item, quote.linePolicy, region));
  } catch (e) { problem = e instanceof Error ? e.message : "Package unavailable."; }
  const missing = missingRecommendedSoftware(quote.items, recommended);
  const complete = !problem && !missing.length;
  const historyReady = quote.libraryHistoryReady !== false;

  function savePackage(latest: SoftwarePackage, agentPricingByLineKey?: Record<string, SoftwarePackageLineAgentPricing>) {
    const saved = quote.addSoftwarePackage(latest, system, systemNumber, agentPricingByLineKey);
    if (!saved) throw new Error("Software package could not be saved. Your quote has not changed. Check the quote error and retry.");
    setPendingAgentPackage(null);
    navigate("/quote/computer-system");
  }

  async function begin() {
    setError(null); setBusy(true);
    try {
      const latest = await getSoftwarePackage(pkg.id);
      if (latest.updatedAt !== pkg.updatedAt) {
        onRefresh(); throw new Error("This package changed. Review its updated lines and try again.");
      }
      const { isAgent } = getActiveProposalSellingContext();
      if (isAgent) {
        const latestRecommended = buildSoftwarePackageItems(latest, system, systemNumber, quote.items)
          .map((item) => applyQuoteLinePolicy(item, quote.linePolicy, region));
        const latestMissing = missingRecommendedSoftware(quote.items, latestRecommended);
        const linesToPrice = agentPricedPackageLines(latestMissing);
        if (linesToPrice.length > 0) {
          setPendingAgentPackage({
            pkg: latest,
            linesToPrice,
            libraryLinesCount: latestMissing.length - linesToPrice.length,
          });
          return;
        }
      }
      savePackage(latest);
    } catch (e) { setError(e instanceof Error ? e.message : "Could not load this software package."); onRefresh(); }
    finally { setBusy(false); }
  }

  function confirmAgentPackage(pricingByLineKey: Record<string, SoftwarePackageLineAgentPricing>) {
    if (!pendingAgentPackage) return;
    setError(null); setBusy(true);
    try {
      savePackage(pendingAgentPackage.pkg, pricingByLineKey);
    } catch (e) { setError(e instanceof Error ? e.message : "Software package could not be saved."); }
    finally { setBusy(false); }
  }

  const title = <h3 className="text-sm font-semibold">{softwarePackageHeading(pkg)}{systemNumber !== null ? ` · System ${systemNumber}` : ""}</h3>;
  const content = <>
    {problem ? <p role="alert" className="mt-3 text-sm text-destructive">{problem}</p> :
      <div className="mt-3 divide-y divide-border rounded-sm border border-border">{recommended.map((item) => {
        const existing = quote.items.find((line) => line.itemNumber === item.itemNumber &&
          line.configurationCode === item.configurationCode && quoteItemSystemNumber(line) === systemNumber);
        const display = existing
          ? { ...item, discount: existing.discount, agencySalesPrice: existing.agencySalesPrice }
          : item;
        const pricing = quoteLinePricing(display, region);
        return <div key={`${item.itemNumber}:${item.configurationCode}`} data-testid={`recommended-part-${item.itemNumber}`} className="flex flex-wrap items-start justify-between gap-4 p-4">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">{item.itemNumber}{item.configurationCode && ` / ${item.configurationCode}`}</p>
            <p className="mt-1 text-sm">{item.configurationName || item.description}</p>
            <QuotePartQuantityStatus items={quote.items} itemNumber={item.itemNumber} configurationCode={item.configurationCode} />
          </div>
          <div className="text-right text-xs">
            <p>Qty {item.quantity} · <PriceCell prices={item.prices} region={region} showCurrencyCode={false} /></p>
            <p className={`mt-1 ${isHorizonLibrary(item) ? "font-semibold text-primary" : "text-muted-foreground"}`}>
              {quoteDiscountLabel(display.discount, false)} discount{isHorizonLibrary(item) && " · Library"}
            </p>
            <p className="mt-1 font-semibold">Net: {pricing.lineTotal === null ? "Unpriced" : money(pricing.lineTotal, pricing.currency)}</p>
          </div>
        </div>;
      })}</div>}
    {!historyReady && <p role={quote.libraryCatalogError ? "alert" : "status"} className="mt-3 text-sm text-muted-foreground">
      {quote.libraryCatalogError ? <>Could not load library history. <button type="button" className="cursor-pointer underline" onClick={() => quote.retryLibraryCatalog?.()}>Retry</button></> : "Loading library history…"}
    </p>}
    {error && <p role="alert" className="mt-3 text-sm text-destructive">{error}</p>}
    <button type="button" data-testid="button-add-recommended-software" disabled={busy || complete || !!problem || !historyReady}
      onClick={() => { void begin(); }}
      className="mt-4 cursor-pointer rounded-sm bg-primary px-4 py-2.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-60">
      {busy ? "Loading…" : complete ? (systemNumber !== null ? `Added to System ${systemNumber}` : "Added to Proposal")
        : system?.quoteType === "new-system" ? "Add Recommended Software" : "Add Software Package"}
    </button>
  </>;
  return <article data-testid={`recommended-package-${pkg.id}`} className="rounded-sm border border-border p-4">
    {collapsible ? <details className="group/package" data-testid={`software-package-details-${pkg.id}`}>
      <summary data-testid={`toggle-software-package-${pkg.id}`}
        className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        {title}
        <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
          {pkg.lines.length} {pkg.lines.length === 1 ? "line" : "lines"}
          <ChevronDown aria-hidden="true" className="h-4 w-4 transition-transform group-open/package:rotate-180" />
        </span>
      </summary>
      {content}
    </details> : <>{title}{content}</>}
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
  </article>;
}
