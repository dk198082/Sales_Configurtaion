import { useRef, useState } from "react";
import { ArrowDown, ArrowUp, CornerUpLeft, Pencil, Trash2 } from "lucide-react";
import { QuoteQuantityEditor } from "@/components/quote-quantity-editor";
import { QuoteRemoveButton } from "@/components/quote-remove-button";
import { currencyFor, money, REGIONS, type RegionKey } from "@/lib/format";
import { PRICE_LIST_REGION, quoteItemKey, type PriceListId, type QuoteItem } from "@/lib/quote-items";
import { summarizeOptionalQuote, summarizeQuote } from "@/lib/quote-summary";
import { QuoteDiscountForm } from "@/components/quote-discount-form";
import { effectiveUnitPrice, quoteDiscountLabel, quoteLinePricing, type QuoteDiscount } from "@/lib/quote-discounts";
import { groupQuoteItems, quoteSystemColor } from "@/lib/quote-systems";
import { getReviewGroups, type QuoteReviewLayout } from "@/lib/quote-review-layout";
import { isHorizonLibrary } from "@/lib/quote-libraries";
import { isServiceItemNumber } from "@/lib/quote-services";
import { QuoteServicePriceEditor, type SetServicePrice } from "@/components/quote-service-price-editor";
import { QuoteConfigurationEditor } from "@/components/quote-configuration-editor";
import type { SetQuoteConfiguration } from "@/lib/quote-configurations";
import { QuoteOptionalField } from "@/components/quote-optional-field";
import type { SetQuoteOptional } from "@/lib/quote-items";

export function QuoteSummaryPanel({ items, priceListId, error, onRemove, onMove, onOpenSource, onSetQuantity, onSetDiscount, onSetPrice, onSetConfiguration, onSetOptional, activeSystemNumber, discountEditable = true, reviewLayout, showPriceList = true }: {
  items: QuoteItem[];
  reviewLayout?: QuoteReviewLayout | null;
  priceListId: PriceListId | null;
  error: string | null;
  onRemove: (item: QuoteItem) => boolean;
  onMove: (item: QuoteItem, direction: -1 | 1) => boolean;
  onOpenSource: (item: QuoteItem) => Promise<void>;
  onSetQuantity: (item: QuoteItem, quantity: number) => boolean;
  onSetDiscount: (item: QuoteItem, region: RegionKey, discount: QuoteDiscount) => boolean;
  onSetPrice?: SetServicePrice;
  onSetConfiguration?: SetQuoteConfiguration;
  onSetOptional?: SetQuoteOptional;
  activeSystemNumber?: number | null;
  discountEditable?: boolean;
  showPriceList?: boolean;
}) {
  const [openingKey, setOpeningKey] = useState<string | null>(null);
  const [navigationError, setNavigationError] = useState<string | null>(null);
  const [editingKey, setEditingKey] = useState<string | null>(null);
  const quantityButton = useRef<HTMLButtonElement>(null);
  const [editingDiscountKey, setEditingDiscountKey] = useState<string | null>(null);
  const discountButton = useRef<HTMLButtonElement>(null);
  const region = priceListId ? PRICE_LIST_REGION[priceListId] : null;
  const regionLabel = region ? REGIONS.find((r) => r.key === region)?.label ?? null : null;
  const summary = summarizeQuote(items, region);
  const regularCount = items.filter((i) => !i.optional).length;
  const optionalCount = items.length - regularCount;
  const optionalSummary = summarizeOptionalQuote(items, region);
  const pricedLines = regularCount - summary.unpricedLines;
  const groups = reviewLayout ? getReviewGroups(items, reviewLayout) : groupQuoteItems(items, activeSystemNumber);
  if (reviewLayout && activeSystemNumber && !groups.some((group) => group.systemNumber === activeSystemNumber)) {
    groups.push({ systemNumber: activeSystemNumber, items: [] });
  }
  const hasSystems = groups.some((g) => g.systemNumber !== null);
  const actionClass = "inline-flex items-center gap-1 rounded-sm p-1 text-xs text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

  async function openSource(item: QuoteItem) {
    setNavigationError(null);
    setOpeningKey(quoteItemKey(item));
    try { await onOpenSource(item); }
    catch (error) { setNavigationError(error instanceof Error ? error.message : "Could not open this line's selection. Please try again."); }
    finally { setOpeningKey(null); }
  }

  const renderLine = (item: QuoteItem, index: number, groupItems: QuoteItem[], color: string | null) => {
    const pricing = region ? quoteLinePricing(item, region) : null;
    const currency = pricing?.currency ?? "";
    const label = `${item.itemNumber}${item.configurationCode ? ` configuration ${item.configurationCode}` : ""}`;
    const lineTotal = region && <span data-testid="quote-summary-line-total" className="text-sm font-semibold text-right" aria-label="Line total">
      {pricing?.lineTotal === null ? <span className="text-xs font-normal text-destructive">{pricing.problem ? "Review discount" : "Unpriced"}</span> : money(pricing?.lineTotal, currency)}
    </span>;
    return (
      <li key={quoteItemKey(item)} data-testid="quote-summary-line" className="relative px-4 py-2.5">
        {color && <span aria-hidden="true" data-testid="quote-line-system-indicator" className="absolute left-0 top-0 bottom-0 w-1" style={{ backgroundColor: color }} />}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-semibold break-words">{item.itemNumber}</p>
            <p className="text-xs text-muted-foreground line-clamp-2">{item.description}</p>
            <QuoteConfigurationEditor item={item} priceListId={priceListId} onSave={onSetConfiguration} disabled={openingKey !== null} />
          </div>
          <div className="shrink-0 flex flex-col items-end gap-0.5 whitespace-nowrap">
            {region && onSetPrice && isServiceItemNumber(item.itemNumber) ? (
              <QuoteServicePriceEditor key={`${quoteItemKey(item)}:${region}`} item={item} region={region}
                disabled={openingKey !== null} onSave={onSetPrice}>{lineTotal}</QuoteServicePriceEditor>
            ) : lineTotal}
            <button type="button" aria-label={`Change quantity for ${label}`} aria-expanded={editingKey === quoteItemKey(item)}
              ref={editingKey === quoteItemKey(item) ? quantityButton : undefined}
              disabled={openingKey !== null} title="Change quantity"
              onClick={() => { setEditingDiscountKey(null); setEditingKey((key) => key === quoteItemKey(item) ? null : quoteItemKey(item)); }}
              className="inline-flex items-center gap-1 rounded-sm px-1 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              Qty <span data-testid="quote-summary-quantity" className="text-foreground font-medium">{item.quantity}</span><Pencil aria-hidden="true" className="h-3 w-3" />
            </button>
            {discountEditable || isHorizonLibrary(item) || item.packageDiscount || item.distributorDiscount ? <button type="button" aria-label={`Change discount for ${label}`} aria-expanded={editingDiscountKey === quoteItemKey(item)}
              ref={editingDiscountKey === quoteItemKey(item) ? discountButton : undefined}
              disabled={!region || openingKey !== null} title="Change discount"
              onClick={() => { setEditingKey(null); setEditingDiscountKey((key) => key === quoteItemKey(item) ? null : quoteItemKey(item)); }}
              className="inline-flex items-center gap-1 rounded-sm px-1 py-0.5 text-xs text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
              Discount <span data-testid="quote-summary-discount" className="font-medium text-foreground">{quoteDiscountLabel(item.discount, false)}</span><Pencil aria-hidden="true" className="h-3 w-3" />
            </button> : <p className="px-1 py-0.5 text-xs text-muted-foreground">
              Discount <span data-testid="quote-summary-discount" className="font-medium text-foreground">{quoteDiscountLabel(item.discount, false)}</span>
            </p>}
            {typeof item.agencySalesPrice === "number" && item.agencySalesPrice > 0 && (
              <p className="px-1 text-[11px] text-muted-foreground" data-testid="quote-summary-agency-fee">
                Agency Fee <span className="font-mono font-medium text-foreground">{money(item.agencyFee ?? 0, currency)}</span>
              </p>
            )}
          </div>
        </div>
        {onSetOptional ? <div data-testid="quote-line-optional" className="mt-0.5 px-1 text-right">
          <QuoteOptionalField item={item} onSave={onSetOptional} compact />
        </div> : <p data-testid="quote-line-optional" className="mt-0.5 px-1 text-right text-xs text-muted-foreground">Optional: <span className="text-foreground">{item.optional ? "Yes" : "No"}</span></p>}
        {editingKey === quoteItemKey(item) && <QuoteQuantityEditor item={item} disabled={openingKey !== null} onSave={onSetQuantity} onCancel={() => { quantityButton.current?.focus(); setEditingKey(null); }} />}
        {pricing?.problem && <p role="alert" className="mt-1 text-xs text-destructive whitespace-normal">{pricing.problem}</p>}
        {(discountEditable || isHorizonLibrary(item) || item.packageDiscount || item.distributorDiscount) && editingDiscountKey === quoteItemKey(item) && region && (
          <div className="mt-2">
            <QuoteDiscountForm key={`${quoteItemKey(item)}:${region}:${currency}`} compact discount={item.discount} currency={currency} unitPrice={effectiveUnitPrice(item, region)}
              disabled={openingKey !== null}
              onSave={(discount) => {
                const saved = onSetDiscount(item, region, discount);
                if (saved) { discountButton.current?.focus(); setEditingDiscountKey(null); }
                return saved;
              }}
              onCancel={() => { discountButton.current?.focus(); setEditingDiscountKey(null); }} />
          </div>
        )}
        <div className="mt-2 flex flex-wrap items-center gap-1">
          <button type="button" className={actionClass} disabled={!priceListId || openingKey !== null} aria-label={`Go to selection for ${label}`} onClick={() => openSource(item)}>
            <CornerUpLeft aria-hidden="true" className="h-3 w-3" />{openingKey === quoteItemKey(item) ? "Opening…" : "Go to selection"}
          </button>
          <div className="ml-auto flex items-center gap-1">
            <button type="button" className={actionClass} disabled={index === 0 || openingKey !== null} aria-label={`Move up ${label}`} title="Move up" onClick={() => { setNavigationError(null); onMove(item, -1); }}><ArrowUp aria-hidden="true" className="h-3.5 w-3.5" /></button>
            <button type="button" className={actionClass} disabled={index === groupItems.length - 1 || openingKey !== null} aria-label={`Move down ${label}`} title="Move down" onClick={() => { setNavigationError(null); onMove(item, 1); }}><ArrowDown aria-hidden="true" className="h-3.5 w-3.5" /></button>
            <QuoteRemoveButton item={item} className={`${actionClass} text-destructive hover:text-destructive`} disabled={openingKey !== null} onRemove={(line) => { setNavigationError(null); return onRemove(line); }}><Trash2 aria-hidden="true" className="h-3 w-3" />Remove</QuoteRemoveButton>
          </div>
        </div>
      </li>
    );
  };

  return (
    <aside
      data-testid="quote-summary"
      aria-label="Proposal summary"
      className="w-full overflow-hidden border border-border rounded-md bg-card text-card-foreground flex flex-col max-h-[calc(100dvh-7rem)]"
    >
      <header className="px-4 pt-3 pb-2 border-b border-border">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-sm font-semibold uppercase tracking-wide">Proposal</h2>
          <span className="text-xs text-muted-foreground">
            {items.length} {items.length === 1 ? "line" : "lines"} · Qty {summary.totalQuantity}
          </span>
        </div>
        {showPriceList && <p className="text-xs text-muted-foreground mt-0.5">
          {regionLabel ? `Price list: ${regionLabel}` : "No price list selected"}
        </p>}
        <div className="tick mt-2" aria-hidden="true" />
      </header>

      {error && (
        <p role="alert" className="mx-4 mt-3 rounded-sm border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          {error}
        </p>
      )}
      {navigationError && <p role="alert" className="mx-4 mt-3 text-xs text-destructive">{navigationError}</p>}

      {groups.length === 0 ? (
        !error && (
          <div className="px-4 py-6 text-center">
            <p className="text-sm font-medium">No lines yet</p>
            <p className="text-xs text-muted-foreground mt-1">Items you add will build up here with running totals.</p>
          </div>
        )
      ) : (
        <>
          {!region && (
            <p className="mx-4 mt-3 rounded-sm bg-muted px-3 py-2 text-xs text-muted-foreground">
              Choose a price list to display pricing.
            </p>
          )}
          {region && (
            <section aria-label="Quote totals" data-testid="quote-summary-totals" className="shrink-0 border-b border-border bg-muted/40 px-4 py-3">
              {summary.unpricedLines > 0 && (
                <p role="status" className="mb-2 text-xs text-destructive">
                  {summary.unpricedLines} of {regularCount} {regularCount === 1 ? "line has no price or needs discount review." : "lines have no price or need discount review."}
                  {pricedLines > 0 ? " Totals below are incomplete." : ""}
                </p>
              )}
              {summary.currencyTotals.length === 0 && optionalCount > 0 && regularCount === 0 ? (
                <dl className="space-y-1">
                  {[...new Set(items.map((item) => currencyFor(region, item.prices)))].map((currency) => (
                    <div key={currency} className="flex items-baseline justify-between gap-2">
                      <dt className="text-xs text-muted-foreground">Total</dt>
                      <dd data-testid={`quote-summary-total-${currency}`} className="text-lg font-bold">{money(0, currency)}</dd>
                    </div>
                  ))}
                </dl>
              ) : summary.currencyTotals.length === 0 ? (
                <p className="text-sm text-muted-foreground">Total unavailable</p>
              ) : (
                <dl className="space-y-1">
                  {summary.currencyTotals.map((t) => (
                    <div key={t.currency} className="flex items-baseline justify-between gap-2">
                      <dt className="text-xs text-muted-foreground">
                        {summary.unpricedLines > 0 ? "Priced subtotal" : "Total"}
                      </dt>
                      <dd data-testid={`quote-summary-total-${t.currency}`} className="text-lg font-bold">
                        {money(t.amount, t.currency)}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
              {optionalCount > 0 && (
                <section data-testid="quote-optional-totals" aria-label="Optional totals" className="mt-3 border-t border-dashed border-border pt-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Optional · not included in total</p>
                  {optionalSummary.unpricedLines > 0 && (
                    <p role="status" data-testid="status-optional-unpriced" className="mt-1 text-xs text-destructive">
                      {optionalSummary.unpricedLines} of {optionalCount} optional {optionalCount === 1 ? "line has no price or needs discount review." : "lines have no price or need discount review."}
                      {optionalSummary.unpricedLines < optionalCount ? " Optional totals are incomplete." : ""}
                    </p>
                  )}
                  {optionalSummary.currencyTotals.length === 0 ? (
                    <p className="mt-1 text-xs text-muted-foreground">Optional total unavailable</p>
                  ) : (
                    <dl className="mt-1 space-y-0.5">
                      {optionalSummary.currencyTotals.map((t) => (
                        <div key={t.currency} className="flex items-baseline justify-between gap-2">
                          <dt className="text-xs text-muted-foreground">{optionalSummary.unpricedLines > 0 ? "Optional priced subtotal" : "Optional Total"}</dt>
                          <dd data-testid={`quote-optional-total-${t.currency}`} className="text-sm font-semibold">{money(t.amount, t.currency)}</dd>
                        </div>
                      ))}
                    </dl>
                  )}
                </section>
              )}
            </section>
          )}
          <ul className={`flex-1 min-h-0 overflow-y-auto ${hasSystems ? "py-1" : "divide-y divide-border"}`}>
            {groups.map((group, groupIndex) => {
              const color = group.systemNumber === null ? null : quoteSystemColor(group.systemNumber);
              const lines = group.items.map((item, index) => renderLine(item, index, group.items, color));
              if (!hasSystems) return lines;
              const n = group.systemNumber;
              const current = n !== null && n === activeSystemNumber;
              return (
                <li key={`group-${n ?? "other"}-${groupIndex}`} className="list-none px-2 py-1.5" aria-label={n === null ? "Other proposal items" : `System ${n}`}>
                  <div data-testid={n === null ? "quote-system-other" : `quote-system-${n}`} className="rounded-sm border-2 overflow-hidden bg-card" style={{ borderColor: color ?? "hsl(var(--border))" }}>
                    <div className="flex items-center justify-between gap-2 px-2 py-1 text-xs font-semibold" style={color ? { backgroundColor: color, color: "#fff" } : undefined}>
                      <span className={color ? "" : "text-muted-foreground uppercase tracking-wide"}>{n === null ? "Other proposal items" : `System ${n}`}</span>
                      <span className="font-normal">{current && <span data-testid="quote-system-current" className="mr-2 uppercase tracking-wide">Current</span>}{group.items.length} {group.items.length === 1 ? "line" : "lines"}</span>
                    </div>
                    {group.items.length === 0 ? <p className="px-3 py-3 text-xs text-muted-foreground">No lines in System {n} yet. Items you add will appear here.</p> : <ul className="divide-y divide-border">{lines}</ul>}
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </aside>
  );
}
