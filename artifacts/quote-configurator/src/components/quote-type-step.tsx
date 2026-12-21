import { ArrowRight } from "lucide-react";
import { QuoteStepLayout } from "@/components/quote-step-layout";
import { QuoteStepPlaceholder } from "@/components/quote-step-placeholder";

export const QUOTE_TYPES = [
  { id: "new-system", label: "New System" },
  { id: "tooling-accessories", label: "Tooling/Accessories Only" },
  { id: "software", label: "Software Only" },
  { id: "eto", label: "New ETO Request" },
] as const;

export type QuoteTypeId = typeof QUOTE_TYPES[number]["id"];
export const isQuoteType = (value: unknown): value is QuoteTypeId =>
  QUOTE_TYPES.some((option) => option.id === value);

export function QuoteEtoStep({ priceList, storageError }: { priceList: string; storageError: boolean }) {
  return <QuoteStepLayout step={null} title="New ETO Request" backHref="/quote/source"
    context={[{ label: "Price List", value: priceList, testId: "text-quote-pricelist" },
      { label: "Proposal Type", value: "New ETO Request", testId: "text-quote-type" }]} storageError={storageError}>
    <QuoteStepPlaceholder step={{ id: "eto", title: "New ETO Request" }} />
  </QuoteStepLayout>;
}

export function QuoteTypeStep({ priceList, storageError, onChoose, backHref = "/quote/source", isTemplate = false }: {
  priceList: string;
  storageError: boolean;
  onChoose: (value: QuoteTypeId) => void;
  backHref?: string;
  isTemplate?: boolean;
}) {
  return (
    <QuoteStepLayout step={null} title={isTemplate ? "What type of template are you creating?" : "What type of proposal are you creating?"}
      backHref={backHref} context={[{ label: "Price List", value: priceList, testId: "text-quote-pricelist" }]} storageError={storageError}>
      <div aria-label="Proposal type options" className="mt-8 grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
        {QUOTE_TYPES.filter((option) => option.id !== "eto").map((option) => (
          <button key={option.id} type="button" data-testid={`option-quote-type-${option.id}`} onClick={() => onChoose(option.id)}
            className="group text-left rounded-md border border-border bg-card p-6 min-h-36 flex items-center justify-between gap-4 transition-colors hover:border-primary/50 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
            <span className="text-xl font-bold">{option.label}</span>
            <ArrowRight aria-hidden="true" className="h-5 w-5 shrink-0 text-accent group-hover:translate-x-1 transition-transform" />
          </button>
        ))}
      </div>
    </QuoteStepLayout>
  );
}
