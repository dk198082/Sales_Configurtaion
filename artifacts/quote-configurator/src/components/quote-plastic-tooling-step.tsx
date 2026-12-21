import { useState } from "react";
import { useLocation, useSearch } from "wouter";
import { ArrowRight } from "lucide-react";
import { alphabetizeTextOptions } from "@/lib/alphabetical-options";
import type { PartSummary } from "@workspace/api-client-react";
import { QuoteStepLayout } from "@/components/quote-step-layout";
import { QuoteCatalogParts } from "@/components/quote-software-parts";
import { QuoteAddItemDialog } from "@/components/quote-add-item-dialog";
import { PLASTIC_TOOLING_OPTIONS, isPlasticToolingOption, plasticToolingLabel, plasticToolingHref } from "@/lib/quote-plastic-tooling";
import type { PriceListId } from "@/lib/quote-items";
import type { ImpactFamily } from "@/lib/plas-impac";
import type { useQuoteItems } from "@/hooks/use-quote-items";

export function QuotePlasticToolingStep({ priceListId, storageError, quote, modelType }: {
  priceListId: PriceListId; storageError: boolean; quote: ReturnType<typeof useQuoteItems>; modelType: ImpactFamily;
}) {
  const search = new URLSearchParams(useSearch());
  const [, navigate] = useLocation();
  const requested = search.get("section");
  const page = isPlasticToolingOption(requested) ? requested : null;
  const [part, setPart] = useState<PartSummary | null>(null);
  return <QuoteStepLayout step={2} systemNumber={quote.activeSystemNumber}
    title={page ? `Plastic Impact Tooling/Accessories — ${plasticToolingLabel(page)}` : "Select Tooling/Accessories"}
    backHref={page ? "/quote/tooling-accessories" : "/quote/notcher"}
    backLabel={page ? "Back to Tooling/Accessories" : "Back"}
    nextAction={{ href: "/quote/software", title: "Select Software" }} storageError={storageError}>
    {page ? <QuoteCatalogParts key={page} id={`plastic-tooling-${page}`} label={`Plastic Impact ${plasticToolingLabel(page)}`}
      priceListId={priceListId} query={{ toolingGroup: "plastics-impact", plasticToolingOption: page }}
      onChoose={setPart} />
      : <div aria-label="Plastic Impact Tooling/Accessories options" className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
        {alphabetizeTextOptions(PLASTIC_TOOLING_OPTIONS, (entry) => entry.label).map((entry) => <button key={entry.id} type="button" data-testid={`plastic-tooling-option-${entry.id}`}
          onClick={() => navigate(plasticToolingHref(entry.id))}
          className="group flex min-h-32 cursor-pointer items-center justify-between gap-4 rounded-md border border-border bg-card p-5 text-left transition-colors hover:border-primary/50 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
          <span className="text-lg font-bold">{entry.label}</span>
          <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0 text-accent transition-transform group-hover:translate-x-1" />
        </button>)}
      </div>}
    {part && page && <QuoteAddItemDialog key={part.itemNumber} part={part} priceListId={priceListId} onClose={() => setPart(null)}
      onAdd={(item) => quote.add({ ...item, systemNumber: quote.activeSystemNumber, source: {
        kind: "tooling", group: "plastics-impact", page,
        system: { quoteType: "new-system", classification1: "Plas-Impac", classification3: modelType },
      } })} />}
  </QuoteStepLayout>;
}
