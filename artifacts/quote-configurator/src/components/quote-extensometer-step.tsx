import { useState } from "react";
import { useLocation, useSearch } from "wouter";
import { ArrowRight } from "lucide-react";
import { useListParts, type PartSummary } from "@workspace/api-client-react";
import { QuoteStepLayout } from "@/components/quote-step-layout";
import { QuoteCatalogParts } from "@/components/quote-software-parts";
import { QuoteAddItemDialog } from "@/components/quote-add-item-dialog";
import {
  EXTENSOMETER_PAGES,
  isExtensometerPage,
  extensometerPageLabel,
  extensometerSelectionHref,
  isTwoStageVectorSc3,
  orderVectorSc3Options,
  vectorSc3Filters,
  type VectorStage,
} from "@/lib/quote-tooling";
import type { PriceListId } from "@/lib/quote-items";
import type { useQuoteItems } from "@/hooks/use-quote-items";

export function QuoteExtensometerStep({ priceListId, storageError, quote }: {
  priceListId: PriceListId; storageError: boolean; quote: ReturnType<typeof useQuoteItems>;
}) {
  const search = new URLSearchParams(useSearch());
  const [, navigate] = useLocation();
  const requested = search.get("section");
  const page = isExtensometerPage(requested) ? requested : null;
  const vectorSc3 = page === "vector" ? search.get("sc3")?.trim() || null : null;
  const twoStageVector = page === "vector" && isTwoStageVectorSc3(vectorSc3);
  const vectorStage: VectorStage | undefined = twoStageVector
    ? (search.get("stage") === "accessories" ? "accessories" : "optical")
    : undefined;
  const [part, setPart] = useState<PartSummary | null>(null);

  const vectorParts = useListParts(
    { toolingGroup: "extensometers", toolingPage: "vector", page: 1, pageSize: 200 },
    { query: { enabled: page === "vector" && !vectorSc3 } },
  );
  const vectorSc3Options = page === "vector" && !vectorSc3 && vectorParts.data
    ? orderVectorSc3Options(
      [...new Set(vectorParts.data.items.map((item) => item.salesClassification3?.trim()).filter((v): v is string => !!v))],
    )
    : [];

  const title = page === "vector" && vectorSc3
    ? twoStageVector
      ? `Extensometers — Vector — ${vectorSc3} — ${vectorStage === "accessories" ? "Accessories" : "OpticalExt"}`
      : `Extensometers — Vector — ${vectorSc3}`
    : page ? `Extensometers — ${extensometerPageLabel(page)}` : "Extensometers";
  const backHref = page === "vector" && vectorSc3
    ? twoStageVector && vectorStage === "accessories"
      ? extensometerSelectionHref("vector", vectorSc3)
      : "/quote/tooling-accessories?group=extensometers&section=vector"
    : page ? "/quote/tooling-accessories?group=extensometers" : "/quote/tooling-accessories";
  const backLabel = page === "vector" && vectorSc3
    ? twoStageVector && vectorStage === "accessories"
      ? `Back to ${vectorSc3}`
      : "Back to Vector"
    : page ? "Back to Extensometers" : "Back to Tooling/Accessories";
  const nextAction = twoStageVector && vectorStage === "optical"
    ? { href: extensometerSelectionHref("vector", vectorSc3, "accessories"), title: "Accessories" }
    : { href: "/quote/software", title: "Select Software" };

  return <QuoteStepLayout step={1} title={title}
    backHref={backHref}
    backLabel={backLabel}
    nextAction={nextAction} storageError={storageError}>
    {page === "vector" && !vectorSc3 ? (
      vectorParts.isLoading ? <p className="mt-8 text-sm text-muted-foreground">Loading Vector options…</p>
        : vectorParts.isError ? <p role="alert" className="mt-8 text-sm text-destructive">Could not load Vector options.</p>
        : <div aria-label="Vector Sales Class 3 options" className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
          {vectorSc3Options.map((sc3) => <button key={sc3} type="button" data-testid={`tooling-extensometers-vector-${sc3}`}
            onClick={() => navigate(extensometerSelectionHref("vector", sc3))}
            className="group flex min-h-32 cursor-pointer items-center justify-between gap-4 rounded-md border border-border bg-card p-5 text-left transition-colors hover:border-primary/50 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
            <span className="text-lg font-bold">{sc3}</span>
            <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0 text-accent transition-transform group-hover:translate-x-1" />
          </button>)}
        </div>
    ) : page ? <QuoteCatalogParts key={`${page}:${vectorSc3 ?? ""}:${vectorStage ?? ""}`}
      id={vectorSc3 ? `tooling-extensometers-vector-${vectorSc3}${vectorStage ? `-${vectorStage}` : ""}` : `tooling-extensometers-${page}`}
      label={vectorSc3 ? `Vector ${vectorSc3}${vectorStage === "accessories" ? " Accessories" : vectorStage === "optical" ? " OpticalExt" : ""}` : `Extensometers ${extensometerPageLabel(page)}`}
      priceListId={priceListId}
      filters={vectorSc3 ? vectorSc3Filters(vectorSc3, vectorStage) : undefined}
      query={{ toolingGroup: "extensometers", toolingPage: page }}
      onChoose={setPart} />
      : <div aria-label="Extensometer pages" className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
        {EXTENSOMETER_PAGES.map((entry) => <button key={entry.id} type="button" data-testid={`tooling-extensometers-${entry.id}`}
          onClick={() => navigate(extensometerSelectionHref(entry.id))}
          className="group flex min-h-32 cursor-pointer items-center justify-between gap-4 rounded-md border border-border bg-card p-5 text-left transition-colors hover:border-primary/50 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
          <span className="text-lg font-bold">{entry.label}</span>
          <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0 text-accent transition-transform group-hover:translate-x-1" />
        </button>)}
      </div>}
    {part && page && <QuoteAddItemDialog key={part.itemNumber} part={part} priceListId={priceListId} onClose={() => setPart(null)}
      onAdd={(item) => {
        const saved = quote.add({ ...item, systemNumber: null, source: {
          kind: "tooling", group: "extensometers", page,
          ...(vectorSc3 ? { sc3: vectorSc3 } : {}),
          ...(vectorStage ? { stage: vectorStage } : {}),
          system: { quoteType: "tooling-accessories", classification1: null, classification3: null },
        } });
        if (saved && twoStageVector && vectorStage === "optical") {
          navigate(extensometerSelectionHref("vector", vectorSc3, "accessories"));
        }
        return saved;
      }} />}
  </QuoteStepLayout>;
}
