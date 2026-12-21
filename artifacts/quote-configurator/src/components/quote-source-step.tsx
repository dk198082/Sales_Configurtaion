import { ArrowRight } from "lucide-react";
import { Link } from "wouter";
import { QuoteStepLayout } from "@/components/quote-step-layout";
import { QUOTE_SOURCES } from "@/lib/quote-steps";

export function QuoteSourceStep({ source, priceList, storageError, onChoose }: {
  source?: "previous";
  onChoose: (id: typeof QUOTE_SOURCES[number]["id"]) => void;
  priceList: string;
  storageError: boolean;
}) {
  const selected = QUOTE_SOURCES.find((option) => option.id === source);
  return (
    <QuoteStepLayout
      step={null}
      title={selected?.title ?? "How would you like to start?"}
      backHref={selected ? "/quote/source" : "/opportunities"}
      backLabel={selected ? "Back" : "Back to Opportunities"}
      hideReturnToStart={!selected}
      context={[{ label: "Price List", value: priceList, testId: "text-quote-pricelist" }]}
      storageError={storageError}>
      {selected ? (
        <section aria-label={`${selected.title} placeholder`} data-testid={`placeholder-quote-${selected.id}`} className="mt-8 rounded-md border border-dashed border-input bg-card px-6 py-10 text-center">
          <p className="text-sm text-muted-foreground">Details to be defined</p>
        </section>
      ) : (
        <div aria-label="Proposal starting options" className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
          {QUOTE_SOURCES.map((option) =>
            option.disabled ? (
              <button
                key={option.id}
                type="button"
                disabled
                aria-disabled="true"
                data-testid={`option-quote-source-${option.id}`}
                className="text-left rounded-md border border-border/70 bg-muted/60 p-6 min-h-[150px] flex items-center justify-between gap-4 text-muted-foreground opacity-65 cursor-not-allowed"
              >
                <div className="space-y-1.5">
                  <span className="block text-xl font-bold">{option.title}</span>
                  <span className="inline-block rounded-sm border border-border bg-background/60 px-2 py-0.5 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                    Coming Soon
                  </span>
                </div>
                <ArrowRight aria-hidden="true" className="h-5 w-5 shrink-0 text-muted-foreground/50" />
              </button>
            ) : (
              <Link key={option.id} href={option.href} data-testid={`option-quote-source-${option.id}`} onClick={() => onChoose(option.id)}
                className="group text-left rounded-md border border-border bg-card p-6 min-h-[150px] flex items-center justify-between gap-4 transition-colors hover:border-primary/50 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
                <span className="text-xl font-bold">{option.title}</span>
                <ArrowRight aria-hidden="true" className="h-5 w-5 shrink-0 text-accent group-hover:translate-x-1 transition-transform" />
              </Link>
            ),
          )}
        </div>
      )}
    </QuoteStepLayout>
  );
}
