import { useState } from "react";
import { useLocation, useSearch } from "wouter";
import { ArrowRight } from "lucide-react";
import { alphabetizeTextOptions } from "@/lib/alphabetical-options";
import type { PartSummary } from "@workspace/api-client-react";
import { QuoteStepLayout } from "@/components/quote-step-layout";
import { QuoteCatalogParts } from "@/components/quote-software-parts";
import { QuoteAddItemDialog } from "@/components/quote-add-item-dialog";
import {
  MODEL_TOOLING_SC2,
  SYSTEM_TO_TOOLING_GROUP,
  isModelToolingSc2,
  modelToolingHref,
  type ModelToolingSystem,
} from "@/lib/quote-model-tooling";
import type { PriceListId, QuoteItemSource } from "@/lib/quote-items";
import type { useQuoteItems } from "@/hooks/use-quote-items";

function modelToolingSource(systemType: ModelToolingSystem, sc2: string, modelType: string): QuoteItemSource {
  if (systemType === "L-Series") return { kind: "tooling", group: "l-series", sc2, system: { quoteType: "new-system", classification1: "L-Series", classification3: modelType } };
  if (systemType === "SL-Series") return { kind: "tooling", group: "sl-series", sc2, system: { quoteType: "new-system", classification1: "SL-Series", classification3: modelType } };
  return { kind: "tooling", group: "st-series", sc2, system: { quoteType: "new-system", classification1: "ST-Series", classification3: modelType } };
}

export function QuoteModelToolingStep({
  systemType,
  priceListId,
  storageError,
  quote,
  modelType,
}: {
  systemType: ModelToolingSystem;
  priceListId: PriceListId;
  storageError: boolean;
  quote: ReturnType<typeof useQuoteItems>;
  modelType: string;
}) {
  const search = new URLSearchParams(useSearch());
  const [, navigate] = useLocation();
  const group = SYSTEM_TO_TOOLING_GROUP[systemType];
  const requestedSc2 = search.get("sc2");
  const sc2 = isModelToolingSc2(group, requestedSc2) ? requestedSc2 : null;
  const [part, setPart] = useState<PartSummary | null>(null);
  const options = alphabetizeTextOptions(MODEL_TOOLING_SC2[group], (value) => value);

  return (
    <QuoteStepLayout
      step={2}
      systemNumber={quote.activeSystemNumber}
      title={sc2 ? `${systemType} Tooling/Accessories — ${sc2}` : "Select Tooling/Accessories"}
      backHref={sc2 ? "/quote/tooling-accessories" : "/quote/next"}
      backLabel={sc2 ? "Back to Tooling/Accessories" : "Back"}
      nextAction={{ href: "/quote/software", title: "Select Software" }}
      storageError={storageError}
    >
      {sc2 ? (
        <QuoteCatalogParts
          key={`${group}:${sc2}`}
          id={`tooling-${group}-${sc2}`}
          label={`${systemType} ${sc2}`}
          priceListId={priceListId}
          query={{ toolingGroup: group, toolingSc2: sc2 }}
          onChoose={setPart}
        />
      ) : (
        <div
          aria-label={`${systemType} Tooling/Accessories options`}
          className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 sm:gap-4"
        >
          {options.map((entry) => (
            <button
              key={entry}
              type="button"
              data-testid={`model-tooling-option-${group}-${entry}`}
              onClick={() => navigate(modelToolingHref(entry))}
              className="group flex min-h-24 cursor-pointer items-center justify-between gap-4 rounded-md border border-border bg-card p-5 text-left transition-colors hover:border-primary/50 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              <span className="text-base font-bold">{entry}</span>
              <ArrowRight
                aria-hidden="true"
                className="h-4 w-4 shrink-0 text-accent transition-transform group-hover:translate-x-1"
              />
            </button>
          ))}
        </div>
      )}
      {part && sc2 && (
        <QuoteAddItemDialog
          key={part.itemNumber}
          part={part}
          priceListId={priceListId}
          onClose={() => setPart(null)}
          onAdd={(item) =>
            quote.add({
              ...item,
              systemNumber: quote.activeSystemNumber,
              source: modelToolingSource(systemType, sc2, modelType),
            })
          }
        />
      )}
    </QuoteStepLayout>
  );
}
