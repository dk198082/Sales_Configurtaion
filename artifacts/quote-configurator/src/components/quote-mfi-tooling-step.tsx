import { useState } from "react";
import { useLocation, useSearch } from "wouter";
import { ArrowRight } from "lucide-react";
import { alphabetizeTextOptions } from "@/lib/alphabetical-options";
import type { PartSummary } from "@workspace/api-client-react";
import { QuoteStepLayout } from "@/components/quote-step-layout";
import { QuoteCatalogParts } from "@/components/quote-software-parts";
import { QuoteAddItemDialog } from "@/components/quote-add-item-dialog";
import { MFI_CATEGORIES, isMfiCategory, isMfiSc2, mfiCategory, mfiToolingFilters, mfiToolingHref } from "@/lib/quote-mfi-tooling";
import type { PriceListId } from "@/lib/quote-items";
import type { useQuoteItems } from "@/hooks/use-quote-items";

export function QuoteMfiToolingStep({ priceListId, storageError, quote, modelType }: {
  priceListId: PriceListId; storageError: boolean; quote: ReturnType<typeof useQuoteItems>; modelType: string;
}) {
  const search = new URLSearchParams(useSearch());
  const [, navigate] = useLocation();
  const requestedCategory = search.get("category");
  const category = isMfiCategory(requestedCategory) ? requestedCategory : null;
  const requestedSc2 = search.get("section");
  const sc2 = category && isMfiSc2(category, requestedSc2) ? requestedSc2 : null;
  const [part, setPart] = useState<PartSummary | null>(null);
  const options: { id: string; label: string; href: string }[] = category
    ? mfiCategory(category).options.map((option) => ({ id: option, label: option, href: mfiToolingHref(category, option) }))
    : MFI_CATEGORIES.map((entry) => ({ id: entry.id, label: entry.label, href: mfiToolingHref(entry.id) }));
  return <QuoteStepLayout step={2} systemNumber={quote.activeSystemNumber}
    title={category ? `MFI ${mfiCategory(category).label}${sc2 ? ` — ${sc2}` : ""}` : "Select Tooling/Accessories"}
    backHref={category ? sc2 ? mfiToolingHref(category) : "/quote/tooling-accessories" : "/quote/next"}
    backLabel={category ? sc2 ? `Back to ${mfiCategory(category).label}` : "Back to Tooling/Accessories" : "Back"}
    nextAction={{ href: "/quote/software", title: "Select Software" }} storageError={storageError}>
    {category && sc2 ? <QuoteCatalogParts key={`${category}-${sc2}`} id={`mfi-${category}-${sc2}`}
      label={`MFI ${mfiCategory(category).label} ${sc2}`} priceListId={priceListId} filters={mfiToolingFilters(category, sc2)}
      onChoose={setPart} />
      : <div aria-label={category ? `MFI ${mfiCategory(category).label} SC2 options` : "MFI categories"}
        className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
        {alphabetizeTextOptions(options, (entry) => entry.label).map((entry) => <button key={entry.id} type="button" data-testid={`mfi-tooling-option-${entry.id}`}
          onClick={() => { setPart(null); navigate(entry.href); }}
          className="group flex min-h-32 cursor-pointer items-center justify-between gap-4 rounded-md border border-border bg-card p-5 text-left transition-colors hover:border-primary/50 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
          <span className="text-lg font-bold">{entry.label}</span>
          <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0 text-accent transition-transform group-hover:translate-x-1" />
        </button>)}
      </div>}
    {part && category && sc2 && <QuoteAddItemDialog key={part.itemNumber} part={part} priceListId={priceListId}
      onClose={() => setPart(null)} onAdd={(item) => quote.add({ ...item, systemNumber: quote.activeSystemNumber, source: {
        kind: "tooling", group: "mfi", category, sc2,
        system: { quoteType: "new-system", classification1: "MFI", classification3: modelType },
      } })} />}
  </QuoteStepLayout>;
}
