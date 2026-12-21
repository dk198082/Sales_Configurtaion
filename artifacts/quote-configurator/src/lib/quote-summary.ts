import type { QuoteItem } from "./quote-items";
import type { RegionKey } from "./format";
import { quoteLinePricing } from "./quote-discounts";

function summarizeLines(items: QuoteItem[], region: RegionKey | null) {
  const totals = new Map<string, number>();
  let unpricedLines = 0;
  let totalQuantity = 0;
  for (const item of items) {
    totalQuantity += item.quantity;
    if (!region) continue;
    const pricing = quoteLinePricing(item, region);
    if (pricing.lineCents === null) {
      unpricedLines++;
      continue;
    }
    // Sum in minor units so ordinary decimal prices do not accumulate rounding errors.
    totals.set(pricing.currency, (totals.get(pricing.currency) ?? 0) + pricing.lineCents);
  }
  return {
    totalQuantity,
    unpricedLines,
    currencyTotals: [...totals].map(([currency, cents]) => ({ currency, amount: cents / 100 })),
  };
}

export function summarizeQuote(items: QuoteItem[], region: RegionKey | null) {
  return {
    ...summarizeLines(items.filter((item) => !item.optional), region),
    totalQuantity: items.reduce((sum, item) => sum + item.quantity, 0),
  };
}

export function summarizeOptionalQuote(items: QuoteItem[], region: RegionKey | null) {
  return summarizeLines(items.filter((item) => item.optional === true), region);
}
