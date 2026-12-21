import { useState } from "react";
import { useLocation, useSearch } from "wouter";
import { ArrowRight } from "lucide-react";
import { alphabetizeTextOptions } from "@/lib/alphabetical-options";
import type { PartSummary } from "@workspace/api-client-react";
import { QuoteStepLayout } from "@/components/quote-step-layout";
import { QuoteCatalogParts } from "@/components/quote-software-parts";
import { QuoteAddItemDialog } from "@/components/quote-add-item-dialog";
import { QuoteExtensometerStep } from "@/components/quote-extensometer-step";
import { CHAMBER_CATEGORIES, chamberCategoryLabel, chamberSelectionHref, isChamberCategory } from "@/lib/quote-tooling";
import { MODEL_TOOLING_SC2, isModelToolingSc2, toolingOnlySc2Href } from "@/lib/quote-model-tooling";
import type { PriceListId, QuoteItemSource } from "@/lib/quote-items";
import type { useQuoteItems } from "@/hooks/use-quote-items";

export function QuoteToolingStep({ priceListId, storageError, quote }: {
  priceListId: PriceListId; storageError: boolean; quote: ReturnType<typeof useQuoteItems>;
}) {
  const search = new URLSearchParams(useSearch());
  const [, navigate] = useLocation();
  const group = search.get("group") === "chambers-furnaces";
  const isMisc = search.get("group") === "misc";
  const isSc2Group = search.get("group") === "sc2";
  const requestedSc2 = search.get("sc2");
  const sc2 = isSc2Group && isModelToolingSc2("tooling-only-sc2", requestedSc2) ? requestedSc2 : null;
  const requestedCategory = search.get("category");
  const category = group && isChamberCategory(requestedCategory) ? requestedCategory : null;
  const [part, setPart] = useState<PartSummary | null>(null);
  if (search.get("group") === "extensometers") return <QuoteExtensometerStep priceListId={priceListId} storageError={storageError} quote={quote} />;
  const choices = group ? CHAMBER_CATEGORIES.map((entry) => ({ ...entry, href: chamberSelectionHref(entry.id) }))
    : [
      { id: "chambers-furnaces", label: "Chambers&Furnaces", href: "/quote/tooling-accessories?group=chambers-furnaces" },
      { id: "extensometers", label: "Extensometers", href: "/quote/tooling-accessories?group=extensometers" },
      { id: "misc", label: "Misc", href: "/quote/tooling-accessories?group=misc" },
      ...MODEL_TOOLING_SC2["tooling-only-sc2"].map((value) => ({
        id: `sc2-${value}`,
        label: value,
        href: toolingOnlySc2Href(value),
      })),
    ];

  return <QuoteStepLayout step={1}
    title={isMisc ? "Misc" : sc2 ? sc2 : category ? `Chambers&Furnaces — ${chamberCategoryLabel(category)}` : group ? "Chambers&Furnaces" : "Select Tooling/Accessories"}
    backHref={category ? "/quote/tooling-accessories?group=chambers-furnaces" : group || isMisc || sc2 ? "/quote/tooling-accessories" : "/quote/type"}
    backLabel={category ? "Back to Chambers&Furnaces" : group || isMisc || sc2 ? "Back to Tooling/Accessories" : "Back"}
    nextAction={{ href: "/quote/software", title: "Select Software" }} storageError={storageError}>
    {category || isMisc || sc2 ? <QuoteCatalogParts key={isMisc ? "misc" : sc2 ? `sc2:${sc2}` : category} id={isMisc ? "tooling-misc" : sc2 ? `tooling-sc2-${sc2}` : `tooling-chambers-${category}`}
      label={isMisc ? "Misc" : sc2 ? sc2 : `Chambers&Furnaces ${chamberCategoryLabel(category!)}`}
      priceListId={priceListId} query={isMisc ? { toolingGroup: "misc" } : sc2 ? { toolingGroup: "tooling-only-sc2", toolingSc2: sc2 } : { toolingGroup: "chambers-furnaces", category: chamberCategoryLabel(category!) }}
      onChoose={setPart} />
      : <div aria-label={group ? "Chambers&Furnaces categories" : "Tooling/Accessories options"} className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 sm:gap-4">
        {alphabetizeTextOptions(choices, (entry) => entry.label).map((entry) => <button key={entry.id} type="button" data-testid={`tooling-option-${entry.id}`}
          onClick={() => navigate(entry.href)}
          className="group flex min-h-24 cursor-pointer items-center justify-between gap-4 rounded-md border border-border bg-card p-5 text-left transition-colors hover:border-primary/50 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
          <span className="text-base font-bold">{entry.label}</span>
          <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0 text-accent transition-transform group-hover:translate-x-1" />
        </button>)}
      </div>}
    {part && (category || isMisc || sc2) && <QuoteAddItemDialog key={part.itemNumber} part={part} priceListId={priceListId} onClose={() => setPart(null)}
      onAdd={(item) => {
        const context = { quoteType: "tooling-accessories", classification1: null, classification3: null } as const;
        const source: QuoteItemSource = isMisc ? { kind: "tooling", group: "misc", system: context }
          : sc2 ? { kind: "tooling", group: "tooling-only-sc2", sc2, system: context }
          : { kind: "tooling", group: "chambers-furnaces", category: category!, system: context };
        return quote.add({ ...item, systemNumber: null, source });
      }} />}
  </QuoteStepLayout>;
}
