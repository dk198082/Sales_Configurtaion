import type { QuoteItem } from "@/lib/quote-items";
import { quoteItemSystemNumber, quoteSystemColor } from "@/lib/quote-systems";

/** Live totals, not a last-add toast: edits, transfers and removals update these labels. */
export function QuotePartQuantityStatus({ items, itemNumber, configurationCode }: {
  items: QuoteItem[];
  itemNumber: string;
  configurationCode?: string | null;
}) {
  const quantities = new Map<number | null, number>();
  for (const item of items) {
    if (item.itemNumber !== itemNumber || (configurationCode !== undefined && item.configurationCode !== configurationCode)) continue;
    const system = quoteItemSystemNumber(item);
    quantities.set(system, (quantities.get(system) ?? 0) + item.quantity);
  }
  if (!quantities.size) return null;
  const sorted = [...quantities].sort(([a], [b]) => a === b ? 0 : a === null ? 1 : b === null ? -1 : a - b);
  return <div role="status" aria-live="polite" data-testid="part-quote-quantity" className="mt-1 space-y-0.5 text-xs font-bold text-foreground">
    {sorted.map(([system, quantity]) => <p key={system ?? "standalone"} style={system === null ? undefined : { color: quoteSystemColor(system) }}>
      Qty {quantity} in {system === null ? "proposal" : `System ${system}`}
    </p>)}
  </div>;
}
