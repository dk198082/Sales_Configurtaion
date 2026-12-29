import { useId, useState, type Ref } from "react";
import { ChevronDown } from "lucide-react";
import { useGetPart, type PartSummary } from "@workspace/api-client-react";
import { PriceCell } from "@/components/price";
import { PRICE_LIST_REGION, type PriceListId, type QuoteItem } from "@/lib/quote-items";
import { QuotePartQuantityStatus } from "@/components/quote-part-quantity-status";

export function QuotePartConfigurations({ itemNumber, priceListId, quoteItems = [] }: { itemNumber: string; priceListId: PriceListId; quoteItems?: QuoteItem[] }) {
  const part = useGetPart(itemNumber);
  const region = PRICE_LIST_REGION[priceListId];
  if (part.isLoading) return <p role="status" className="p-4 text-sm text-muted-foreground">Loading configurations…</p>;
  if (part.isError) return <div role="alert" className="p-4 text-sm text-destructive">
    Could not load configurations.
    <button type="button" onClick={() => part.refetch()} className="ml-2 cursor-pointer underline">Retry</button>
  </div>;
  if (!part.data?.configurations.length) return <p role="status" className="p-4 text-sm text-muted-foreground">No configurations are available for this part.</p>;
  return <table className="w-full text-left text-sm" aria-label={`Configurations for ${itemNumber}`}>
    <thead className="text-xs text-muted-foreground"><tr>
      <th scope="col" className="px-4 py-2">Configuration</th>
      <th scope="col" className="px-4 py-2">Description</th>
      <th scope="col" className="px-4 py-2">Price</th>
    </tr></thead>
    <tbody>{part.data.configurations.map((configuration) => <tr key={configuration.code}
      data-testid={`review-config-${itemNumber}-${configuration.code}`} className="border-t border-border/60">
      <td className="px-4 py-3 align-top font-medium whitespace-nowrap">{configuration.code}</td>
      <td className="px-4 py-3 align-top whitespace-pre-line break-words">
        {configuration.name || "—"}
        <QuotePartQuantityStatus items={quoteItems} itemNumber={itemNumber} configurationCode={configuration.code} />
      </td>
      <td className="px-4 py-3 align-top"><PriceCell prices={configuration.prices} region={region} showCurrencyCode={false} /></td>
    </tr>)}</tbody>
  </table>;
}

export function QuoteManualPartRow({ part, priceListId, onAdd, quoteItems = [], variant = "review", rowRef, focused = false }: {
  part: PartSummary;
  priceListId: PriceListId;
  onAdd: () => void;
  quoteItems?: QuoteItem[];
  variant?: "review" | "machine" | "software";
  rowRef?: Ref<HTMLTableRowElement>;
  focused?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();
  const region = PRICE_LIST_REGION[priceListId];
  return <>
    <tr ref={rowRef} tabIndex={focused ? -1 : undefined} data-testid={`${variant}-part-${part.itemNumber}`}
      className={`border-t border-border hover:bg-muted/30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${focused ? "bg-primary/5" : ""}`}>
      <td className="px-3 py-3 min-w-[12rem] font-semibold whitespace-nowrap">{part.itemNumber}</td>
      <td className="px-3 py-3">
        {part.description}
        <QuotePartQuantityStatus items={quoteItems} itemNumber={part.itemNumber} />
      </td>
      <td className="px-3 py-3" data-testid={variant === "machine" ? `machine-price-${part.itemNumber}` : undefined}>{part.varyingPriceRegions.includes(region)
        ? <span className="whitespace-nowrap text-xs text-muted-foreground">per config</span>
        : <PriceCell prices={part.gridPrices} region={region} showCurrencyCode={variant !== "review"} />}</td>
      <td className="px-3 py-3">
        {part.configurationCount > 0 && <button type="button" data-testid={`button-${variant}-configs-${part.itemNumber}`}
          aria-expanded={expanded} aria-controls={panelId}
          aria-label={`${expanded ? "Hide" : "Show"} ${part.configurationCount} configurations for ${part.itemNumber}`}
          onClick={() => setExpanded(!expanded)}
          className="inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-sm px-2 py-1 text-xs font-medium hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          {part.configurationCount} {part.configurationCount === 1 ? "config" : "configs"}
          <ChevronDown aria-hidden="true" className={`h-4 w-4 transition-transform ${expanded ? "rotate-180" : ""}`} />
        </button>}
      </td>
      <td className="px-3 py-3 text-right">
        <button type="button" data-testid={variant === "review" ? `button-review-add-${part.itemNumber}` : `add-to-quote-${part.itemNumber}`} onClick={onAdd}
          className="cursor-pointer whitespace-nowrap rounded-sm bg-primary px-3 py-2 text-xs font-medium text-primary-foreground hover:bg-primary/90">Add to Proposal</button>
      </td>
    </tr>
    {expanded && part.configurationCount > 0 && <tr>
      <td colSpan={5} className="border-t border-border bg-muted/30 p-0">
        <div id={panelId} data-testid={`${variant}-configurations-${part.itemNumber}`}>
          <QuotePartConfigurations itemNumber={part.itemNumber} priceListId={priceListId} quoteItems={quoteItems} />
        </div>
      </td>
    </tr>}
  </>;
}
