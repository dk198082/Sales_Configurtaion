import { PRICE_LIST_REGION, type PriceListId, type QuoteItem } from "@/lib/quote-items";
import { currencyFor, money } from "@/lib/format";
import { summarizeOptionalQuote, summarizeQuote } from "@/lib/quote-summary";

export function QuoteReviewTotals({ items, priceListId }: { items: QuoteItem[]; priceListId: PriceListId }) {
  if (!items.length) return null;
  const region = PRICE_LIST_REGION[priceListId];
  const regular = summarizeQuote(items, region);
  const optional = summarizeOptionalQuote(items, region);
  const optionalCount = items.filter((item) => item.optional).length;
  const totals = optionalCount === items.length
    ? [...new Set(items.map((item) => currencyFor(region, item.prices)))].map((currency) => ({ currency, amount: 0 }))
    : regular.currencyTotals;
  return (
    <section aria-label="Quote totals" data-testid="review-quote-totals" className="mt-4 rounded-md border border-border bg-muted/40 px-4 py-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-2">
        <div className="flex items-baseline gap-3">
          <span className="text-sm font-semibold uppercase tracking-wide text-foreground">Proposal</span>
          <span className="text-sm text-muted-foreground">{items.length} {items.length === 1 ? "line" : "lines"} · Qty {regular.totalQuantity}</span>
        </div>
        <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
          <div className="flex items-baseline gap-2.5">
            <span className="text-sm text-muted-foreground">{regular.unpricedLines ? "Incomplete Total" : "Total"}</span>
            <div className="flex items-baseline gap-3">
              {totals.map(({ currency, amount }) => (
                <span key={currency} data-testid="review-total" className="text-xl font-bold tabular-nums">{money(amount, currency)}</span>
              ))}
            </div>
          </div>
          {optionalCount > 0 && (
            <div data-testid="review-optional-totals" className="flex items-baseline gap-2.5 border-l border-border pl-6">
              <span className="text-sm text-muted-foreground">{optional.unpricedLines ? "Incomplete Optional Total" : "Optional Total"}</span>
              <div className="flex items-baseline gap-3">
                {optional.currencyTotals.map(({ currency, amount }) => (
                  <span key={currency} className="text-lg font-semibold tabular-nums">{money(amount, currency)}</span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
      {(regular.unpricedLines > 0 || optional.unpricedLines > 0) && (
        <div className="mt-1.5 space-y-0.5 border-t border-border/60 pt-1.5">
          {regular.unpricedLines > 0 && <p role="status" className="text-xs text-destructive">
            {regular.unpricedLines} regular {regular.unpricedLines === 1 ? "line has" : "lines have"} missing pricing or a discount requiring review and {regular.unpricedLines === 1 ? "is" : "are"} excluded from this total.
          </p>}
          {optional.unpricedLines > 0 && <p role="status" className="text-xs text-destructive">
            {optional.unpricedLines} optional {optional.unpricedLines === 1 ? "line has" : "lines have"} missing pricing or a discount requiring review and {optional.unpricedLines === 1 ? "is" : "are"} excluded from this total.
          </p>}
        </div>
      )}
    </section>
  );
}
