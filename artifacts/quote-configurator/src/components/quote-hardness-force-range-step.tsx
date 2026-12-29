import { useState } from "react";
import { useLocation } from "wouter";
import { ArrowRight } from "lucide-react";
import type { PartSummary } from "@workspace/api-client-react";
import { QuoteStepLayout } from "@/components/quote-step-layout";
import { QuoteCatalogParts } from "@/components/quote-software-parts";
import { QuoteAddItemDialog } from "@/components/quote-add-item-dialog";
import { HARDNESS_SYSTEM, type HardnessForceRangeStep, type HardnessSubclass } from "@/lib/quote-hardness";
import type { PriceListId } from "@/lib/quote-items";
import type { useQuoteItems } from "@/hooks/use-quote-items";

export function QuoteHardnessForceRangeStep({
  stage,
  priceListId,
  storageError,
  quote,
  modelType,
}: {
  stage: HardnessForceRangeStep;
  priceListId: PriceListId;
  storageError: boolean;
  quote: ReturnType<typeof useQuoteItems>;
  modelType: HardnessSubclass;
}) {
  const [, navigate] = useLocation();
  const [part, setPart] = useState<PartSummary | null>(null);
  const isPrompt = stage === "force-range";

  return (
    <QuoteStepLayout
      step={1}
      systemNumber={quote.activeSystemNumber}
      title={isPrompt ? "Include Force Range Extension?" : "Select Force Range Extension"}
      backHref={isPrompt ? "/quote/next" : "/quote/force-range"}
      nextAction={!isPrompt ? { href: "/quote/tooling-accessories", title: "Select Tooling/Accessories" } : undefined}
      storageError={storageError}
    >
      {isPrompt ? (
        <div
          role="group"
          aria-label="Include Force Range Extension"
          className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4"
        >
          {(["yes", "no"] as const).map((choice) => (
            <button
              key={choice}
              type="button"
              data-testid={`button-force-range-${choice}`}
              onClick={() => navigate(choice === "yes" ? "/quote/force-range-items" : "/quote/tooling-accessories")}
              className="group flex min-h-32 cursor-pointer items-center justify-between gap-4 rounded-md border border-border bg-card p-5 text-left transition-colors hover:border-primary/50 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              <span className="text-lg font-bold">{choice === "yes" ? "Yes" : "No"}</span>
              <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0 text-accent transition-transform group-hover:translate-x-1" />
            </button>
          ))}
        </div>
      ) : (
        <QuoteCatalogParts
          id="hardness-force-range"
          label="Force Range Extension"
          priceListId={priceListId}
          query={{ toolingGroup: "hardness-force-range" }}
          onChoose={setPart}
        />
      )}

      {part && (
        <QuoteAddItemDialog
          key={part.itemNumber}
          part={part}
          priceListId={priceListId}
          onClose={() => setPart(null)}
          onAdd={(item) => {
            const added = quote.add({
              ...item,
              systemNumber: quote.activeSystemNumber,
              source: {
                kind: "tooling",
                group: "hardness-force-range",
                system: { quoteType: "new-system", classification1: HARDNESS_SYSTEM, classification3: modelType },
              },
            });
            if (added) {
              navigate("/quote/tooling-accessories");
            }
            return added;
          }}
        />
      )}
    </QuoteStepLayout>
  );
}
