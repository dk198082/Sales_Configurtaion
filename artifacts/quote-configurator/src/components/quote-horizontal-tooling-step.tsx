import { useState } from "react";
import type { PartSummary } from "@workspace/api-client-react";
import { QuoteStepLayout } from "@/components/quote-step-layout";
import { QuoteCatalogParts } from "@/components/quote-software-parts";
import { QuoteAddItemDialog } from "@/components/quote-add-item-dialog";
import { horizontalToolingFilters } from "@/lib/quote-tooling";
import type { PriceListId } from "@/lib/quote-items";
import type { useQuoteItems } from "@/hooks/use-quote-items";

export function QuoteHorizontalToolingStep({ priceListId, storageError, quote, modelType }: {
  priceListId: PriceListId; storageError: boolean; quote: ReturnType<typeof useQuoteItems>; modelType: string;
}) {
  const [part, setPart] = useState<PartSummary | null>(null);
  return <QuoteStepLayout step={2} systemNumber={quote.activeSystemNumber}
    title="Select Tooling/Accessories" backHref="/quote/next"
    nextAction={{ href: "/quote/software", title: "Select Software" }} storageError={storageError}>
    <QuoteCatalogParts id="horizontal-tooling" label="Horizontal Tooling/Accessories"
      priceListId={priceListId} filters={horizontalToolingFilters()}
      onChoose={setPart} />
    {part && <QuoteAddItemDialog key={part.itemNumber} part={part} priceListId={priceListId} onClose={() => setPart(null)}
      onAdd={(item) => quote.add({ ...item, systemNumber: quote.activeSystemNumber, source: {
        kind: "tooling", group: "horizontal",
        system: { quoteType: "new-system", classification1: "Horizontal", classification3: modelType },
      } })} />}
  </QuoteStepLayout>;
}
