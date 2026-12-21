import { useEffect, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { ArrowRight } from "lucide-react";
import { useGetPart, type PartSummary } from "@workspace/api-client-react";
import { QuoteStepLayout } from "@/components/quote-step-layout";
import { QuoteCatalogParts } from "@/components/quote-software-parts";
import { QuoteAddItemDialog } from "@/components/quote-add-item-dialog";
import { METAL_BASE_PARTS, metalBaseChoice, type MetalBaseChoice, type MetalImpactStage } from "@/lib/quote-metal-impact";
import type { PriceListId } from "@/lib/quote-items";
import type { useQuoteItems } from "@/hooks/use-quote-items";

export function QuoteMetalImpactStep({ stage, priceListId, storageError, quote, modelType }: {
  stage: MetalImpactStage; priceListId: PriceListId; storageError: boolean;
  quote: ReturnType<typeof useQuoteItems>; modelType: string;
}) {
  const search = useSearch();
  const [, navigate] = useLocation();
  const [choice, setChoice] = useState<MetalBaseChoice | null>(() => metalBaseChoice(new URLSearchParams(search).get("choice")));
  const [accessory, setAccessory] = useState<PartSummary | null>(null);
  const isBase = stage === "concrete-base";
  const detail = useGetPart(choice ? METAL_BASE_PARTS[choice] : "", { query: { enabled: isBase && choice !== null } });
  useEffect(() => { setChoice(metalBaseChoice(new URLSearchParams(search).get("choice"))); }, [search]);
  const activePart = isBase ? choice && !detail.isError ? detail.data ?? null : null : accessory;

  return <QuoteStepLayout step={isBase ? 1 : 2} systemNumber={quote.activeSystemNumber}
    title={isBase ? "Include Concrete Base?" : "Select Tooling/Accessories"}
    backHref={isBase ? "/quote/next" : "/quote/concrete-base"} storageError={storageError}
    nextAction={isBase ? undefined : { href: "/quote/software", title: "Select Software" }}>
    {isBase ? <>
      <div role="group" aria-label="Include Concrete Base" className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
        {(["yes", "no"] as const).map((value) => <button key={value} type="button"
          data-testid={`option-include-concrete-base-${value}`} onClick={() => setChoice(value)}
          className="group flex min-h-[150px] cursor-pointer flex-col justify-between gap-4 rounded-md border border-border bg-card p-6 text-left transition-colors hover:border-primary/50 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
          <span className="flex items-center justify-between gap-3">
            <span className="text-xl font-bold">{value === "yes" ? "Yes" : "No"}</span>
            <ArrowRight aria-hidden="true" className="h-5 w-5 shrink-0 text-accent transition-transform group-hover:translate-x-1" />
          </span>
          <span className="text-xs text-muted-foreground">{METAL_BASE_PARTS[value]} · {value === "yes" ? "Concrete Base" : "Machine Anchor Bolt"}</span>
        </button>)}
      </div>
      {choice && detail.isLoading && <p role="status" className="mt-4 text-sm">Loading {METAL_BASE_PARTS[choice]}…</p>}
      {choice && detail.isError && <div role="alert" className="mt-4 border border-destructive/30 p-4 text-sm text-destructive">
        Could not load {METAL_BASE_PARTS[choice]}. No item has been added.
        <button type="button" className="ml-3 cursor-pointer underline" onClick={() => detail.refetch()}>Retry</button>
      </div>}
    </> : <QuoteCatalogParts id="metals-impact-tooling" label="Metals Impact Tooling/Accessories" priceListId={priceListId}
      query={{ toolingGroup: "metals-impact" }} onChoose={setAccessory} />}
    {activePart && <QuoteAddItemDialog key={activePart.itemNumber} part={activePart} priceListId={priceListId}
      onClose={() => { setChoice(null); setAccessory(null); }}
      onAdd={(item) => {
        const saved = quote.add({ ...item, systemNumber: quote.activeSystemNumber, source: {
          kind: "tooling", group: "metals-impact", stage,
          system: { quoteType: "new-system", classification1: "Met-Impact", classification3: modelType },
        } });
        if (saved && isBase) navigate("/quote/tooling-accessories");
        return saved;
      }} />}
  </QuoteStepLayout>;
}
