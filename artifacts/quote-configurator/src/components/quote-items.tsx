import { PriceCell } from "@/components/price";
import { QuoteRemoveButton } from "@/components/quote-remove-button";
import { PRICE_LIST_REGION, quoteItemKey, type PriceListId, type QuoteItem } from "@/lib/quote-items";
import { effectiveUnitPrice, quoteDiscountLabel, quoteLinePricing } from "@/lib/quote-discounts";
import { groupQuoteItems, quoteSystemColor } from "@/lib/quote-systems";
import { resolvePartImageUrl, usePrimaryPartImages } from "@/lib/part-images";

export function QuoteItems({ items, priceListId, error, onRemove }: {
  items: QuoteItem[];
  priceListId: PriceListId;
  error: string | null;
  onRemove: (item: QuoteItem) => boolean;
}) {
  const region = PRICE_LIST_REGION[priceListId];
  const groups = groupQuoteItems(items);
  const hasSystems = groups.some((g) => g.systemNumber !== null);
  const primaryImages = usePrimaryPartImages(items.map((item) => item.itemNumber));
  const renderRow = (item: QuoteItem, color: string | null) => {
              const pricing = quoteLinePricing(item, region);
              const thumb = primaryImages[item.itemNumber];
              return <tr key={quoteItemKey(item)} data-testid="quote-item" className="border-t border-border">
                <td className="px-4 py-3" style={color ? { boxShadow: `inset 4px 0 0 ${color}` } : undefined}>
                  <div className="grid grid-cols-[minmax(0,1.5fr)_minmax(9rem,1fr)] items-center gap-4">
                    <div className="min-w-0">
                      <b>{item.itemNumber}</b>{item.optional && <span data-testid="review-line-optional" className="ml-2 inline-block rounded-sm border border-border bg-muted px-1 py-px align-middle text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Optional</span>}<p className="text-xs text-muted-foreground mt-1">{item.description}</p>
                      {item.configurationCode !== null && <p className="text-xs mt-1">Configuration: {item.configurationCode}{item.configurationName ? ` — ${item.configurationName}` : ""}</p>}
                    </div>
                    <div className="flex items-center justify-center">
                      {thumb && (
                        <div className="h-24 w-32 shrink-0 overflow-hidden rounded-sm border border-border bg-muted/20 p-1 flex items-center justify-center">
                          <img src={resolvePartImageUrl(thumb.url, "thumb")} alt={item.description} loading="lazy" decoding="async" className="max-h-full max-w-full object-contain" />
                        </div>
                      )}
                    </div>
                  </div>
                </td>
                <td className="px-4 py-3" data-testid="quote-item-quantity">{item.quantity}</td>
                <td className="px-4 py-3"><PriceCell prices={{ ...item.prices, [region]: effectiveUnitPrice(item, region) }} region={region} /></td>
                <td className="px-4 py-3">{quoteDiscountLabel(item.discount)}{pricing.problem && <p className="mt-1 text-xs text-destructive">{pricing.problem}</p>}</td>
                <td className="px-4 py-3">{pricing.problem ? <span className="text-destructive">Review discount</span> : <PriceCell prices={{ ...item.prices, [region]: pricing.lineTotal }} region={region} />}</td>
                <td className="px-4 py-3"><QuoteRemoveButton item={item} onRemove={onRemove} className="text-xs text-destructive hover:underline" /></td>
              </tr>;
  };
  return (
    <section aria-label="Quote items" className="mt-8">
      <h2 className="text-lg font-semibold mb-3">Quote Items</h2>
      {error && <p role="alert" className="mb-3 text-sm text-destructive">{error}</p>}
      {items.length === 0 ? <p className="text-sm text-muted-foreground">No items added yet.</p> : (
        <div className="overflow-x-auto border border-border rounded-md bg-card">
          <table className="w-full text-sm text-left">
            <thead className="bg-muted/50 text-xs text-muted-foreground"><tr>
              <th className="px-4 py-3" scope="col">Item Number / Configuration</th>
              <th className="px-4 py-3" scope="col">Quantity</th>
              <th className="px-4 py-3" scope="col">Unit Price</th>
              <th className="px-4 py-3" scope="col">Discount</th>
              <th className="px-4 py-3" scope="col">Line Total</th>
              <th className="px-4 py-3" scope="col"><span className="sr-only">Actions</span></th>
            </tr></thead>
            {groups.map((group) => {
              const n = group.systemNumber;
              const color = n === null ? null : quoteSystemColor(n);
              if (!hasSystems) return <tbody key="all">{group.items.map((item) => renderRow(item, null))}</tbody>;
              return <tbody key={`g-${n ?? "other"}`} data-testid={n === null ? "review-system-other" : `review-system-${n}`} style={{ outline: `2px solid ${color ?? "hsl(var(--border))"}`, outlineOffset: "-2px" }}>
                <tr><th colSpan={6} scope="rowgroup" className="px-4 py-1.5 text-xs font-semibold text-left" style={color ? { backgroundColor: color, color: "#fff" } : undefined}>
                  {n === null ? <span className="uppercase tracking-wide text-muted-foreground">Other quote items</span> : `System ${n}`}
                  <span className="ml-2 font-normal">{group.items.length} {group.items.length === 1 ? "line" : "lines"}</span>
                </th></tr>
                {group.items.map((item) => renderRow(item, color))}
              </tbody>;
            })}
          </table>
        </div>
      )}
    </section>
  );
}
