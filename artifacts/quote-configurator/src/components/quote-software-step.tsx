import { useEffect, useRef, useState } from "react";
import { useLocation, useSearch } from "wouter";
import { ArrowRight } from "lucide-react";
import { useGetPart, type PartSummary } from "@workspace/api-client-react";
import { QuoteStepLayout } from "@/components/quote-step-layout";
import { QuoteAddItemDialog } from "@/components/quote-add-item-dialog";
import { QuoteItems } from "@/components/quote-items";
import { QuoteSoftwareParts } from "@/components/quote-software-parts";
import { QuoteServiceOptions } from "@/components/quote-service-options";
import { QuoteStepPlaceholder } from "@/components/quote-step-placeholder";
import { COMPUTER_SYSTEM_ITEMS, SOFTWARE_OPTIONS, SOFTWARE_STEPS, hasQuotedSoftwareLicense, isSoftwareCatalogStep, softwareStepNavigation, type SoftwareStepId } from "@/lib/quote-software";
import type { PriceListId, QuoteSystemContext } from "@/lib/quote-items";
import { softwareQuoteSource } from "@/lib/quote-line-source";
import type { useQuoteItems } from "@/hooks/use-quote-items";
import { QuoteSaveTemplate } from "@/components/quote-save-template";
import { useQuoteDraft } from "@/hooks/quote-draft-context";
import { isTemplateQuote } from "@/lib/quote-flow";
import { QuoteOrderDetails } from "@/components/quote-order-details";
import { QuoteRecommendedSoftware } from "@/components/quote-recommended-software";
import { QuoteSoftwareOnlyPackages } from "@/components/quote-software-only-packages";
import { QuotePartQuantityStatus } from "@/components/quote-part-quantity-status";

function SoftwareChoice({ option, onChoose, focusRequest }: {
  option: typeof SOFTWARE_OPTIONS[number];
  onChoose: (part: PartSummary) => void;
  focusRequest: string | null;
}) {
  const part = useGetPart(option.itemNumber);
  const { quote } = useQuoteDraft();
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (focusRequest && part.data) {
      button.current?.scrollIntoView({ block: "nearest" });
      button.current?.focus({ preventScroll: true });
    }
  }, [focusRequest, part.data]);
  return (
    <div>
      <button ref={button} type="button" data-testid={`option-software-${option.id}`}
        disabled={!part.data || part.isError}
        onClick={() => { if (part.data) onChoose(part.data); }}
        className="group w-full text-left rounded-md border border-border bg-card p-6 min-h-[150px] flex items-center justify-between gap-4 transition-colors hover:border-primary/50 hover:shadow-md disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
        <div>
          <span className="text-xl font-bold block">{option.title}</span>
          <QuotePartQuantityStatus items={quote.items} itemNumber={option.itemNumber} />
        </div>
        <ArrowRight aria-hidden="true" className="h-5 w-5 shrink-0 text-accent group-hover:translate-x-1 transition-transform" />
      </button>
      {part.isLoading && <p role="status" className="mt-2 text-xs text-muted-foreground">Loading software…</p>}
      {part.isError && <div role="alert" className="mt-2 text-sm text-destructive">
        Could not load item {option.itemNumber}.
        <button type="button" onClick={() => part.refetch()} className="ml-2 underline">Retry</button>
      </div>}
    </div>
  );
}

export function QuoteSoftwareStep({ step, priceList, priceListId, storageError, quote, navigationOverride, systemContext, quoteTypeLabel = "Software Only" }: {
  step: SoftwareStepId;
  priceList: string;
  priceListId: PriceListId;
  storageError: boolean;
  quote: ReturnType<typeof useQuoteItems>;
  navigationOverride?: { number: number; title: string; back: string; next: string | null; nextTitle?: string | null };
  systemContext?: QuoteSystemContext;
  quoteTypeLabel?: string;
}) {
  const [activePart, setActivePart] = useState<PartSummary | null>(null);
  const search = useSearch();
  const [, navigate] = useLocation();
  const standaloneSoftware = !systemContext || systemContext.quoteType === "tooling-accessories";
  const hasSoftwarePromptPath = Boolean(systemContext);
  const softwareBaseHref = systemContext ? "/quote/software" : "/quote/software-license";
  const softwareSelectHref = hasSoftwarePromptPath ? "/quote/software?items=1" : "/quote/software-license";
  const queryParams = new URLSearchParams(search);
  const focusItem = queryParams.get("item");
  const showPackages = step === "software-license" && standaloneSoftware && queryParams.get("packages") === "1";
  const softwareItems = step === "software-license" && (!hasSoftwarePromptPath || queryParams.get("items") === "1" || Boolean(focusItem));
  const softwarePrompt = step === "software-license" && hasSoftwarePromptPath && !softwareItems && !showPackages;
  const hasLicense = hasQuotedSoftwareLicense(
    quote.items,
    systemContext?.quoteType === "new-system" ? quote.activeSystemNumber : null,
  );
  const computerSystemsOnly = step === "computer-system" && queryParams.get("systems") === "1";
  const computerPrompt = step === "computer-system" && !computerSystemsOnly && queryParams.get("items") !== "1";
  const computerAccessories = step === "computer-system" && !computerPrompt && !computerSystemsOnly;
  const hasQuotedComputerSystem = computerSystemsOnly && quote.items.some((item) =>
    (COMPUTER_SYSTEM_ITEMS as readonly string[]).includes(item.itemNumber) &&
    (systemContext?.quoteType === "new-system" ? item.systemNumber === quote.activeSystemNumber : true),
  );
  const serviceItems = step === "service-calibration" && (queryParams.get("items") === "1" || Boolean(focusItem));
  const servicePrompt = step === "service-calibration" && !serviceItems;
  const { flow } = useQuoteDraft();
  const templateOnly = isTemplateQuote(flow);
  const navigation = navigationOverride ?? softwareStepNavigation(step, !templateOnly);
  const placeholder = SOFTWARE_STEPS.find((entry) => entry.id === step);

  useEffect(() => {
    if ((step === "software-libraries" || step === "software-afms") && !hasLicense) {
      navigate(softwareSelectHref, { replace: true });
    }
  }, [step, hasLicense, navigate, softwareSelectHref]);

  const canProceedFromSoftware = step !== "software-license" || hasLicense;

  return (
    <QuoteStepLayout step={navigation.number} title={showPackages ? "Software Packages"
        : softwarePrompt ? "Include Software?"
        : step === "software-license" ? "Select Software"
        : step === "computer-system" && !computerPrompt ? computerSystemsOnly ? "Select Computer System" : "Computer System Accessories"
        : serviceItems ? "Add Service Calibration"
        : servicePrompt ? "Include Service Calibration?"
        : navigation.title}
      backHref={showPackages ? softwareSelectHref
        : step === "software-license" && hasSoftwarePromptPath && !softwarePrompt ? softwareBaseHref
        : step === "software-libraries" ? softwareSelectHref
        : step === "computer-system" && computerPrompt && !hasLicense ? softwareBaseHref
        : step === "computer-system" && !computerPrompt ? computerSystemsOnly ? "/quote/computer-system" : "/quote/computer-system?systems=1"
        : serviceItems ? "/quote/service-calibration"
        : navigation.back}
      backLabel={computerAccessories ? "Back to Computer System" : "Back"}
      systemNumber={systemContext?.quoteType === "new-system" ? quote.activeSystemNumber : undefined}
      nextAction={hasQuotedComputerSystem ? { href: "/quote/computer-system?items=1", title: "Add Computer Accessories" }
        : !showPackages && !softwarePrompt && !computerPrompt && !computerSystemsOnly && !servicePrompt && canProceedFromSoftware && navigation.next ? { href: navigation.next, title: navigation.nextTitle! } : undefined}
      context={[
        { label: "Price List", value: priceList, testId: "text-quote-pricelist" },
        { label: "Quote Type", value: quoteTypeLabel, testId: "text-quote-type" },
        ...(systemContext?.classification1 ? [{ label: "Sales Classification 1", value: systemContext.classification1 }] : []),
        ...(systemContext?.classification3 ? [{ label: "Sales Classification 3", value: systemContext.classification3, testId: "text-quote-sc3" }] : []),
      ]} storageError={storageError}>
      {softwarePrompt ? <div aria-label="Software choices" className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
        {[{ label: "Yes", href: "/quote/software?items=1" }, { label: "No", href: "/quote/computer-system" }].map((choice) =>
          <button key={choice.label} type="button" data-testid={`software-include-${choice.label.toLowerCase()}`}
            onClick={() => navigate(choice.href)}
            className="group flex min-h-32 cursor-pointer items-center justify-between gap-4 rounded-md border border-border bg-card p-5 text-left transition-colors hover:border-primary/50 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
            <span className="text-lg font-bold">{choice.label}</span>
            <ArrowRight aria-hidden="true" className="h-4 w-4 text-accent transition-transform group-hover:translate-x-1" />
          </button>)}
      </div> : computerPrompt ? <div aria-label="Computer System choices" className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
        {[{ label: "Yes", href: "/quote/computer-system?systems=1" }, { label: "No", href: "/quote/service-calibration" }].map((choice) =>
          <button key={choice.label} type="button" data-testid={`computer-system-${choice.label.toLowerCase()}`}
            onClick={() => navigate(choice.href)}
            className="group flex min-h-32 cursor-pointer items-center justify-between gap-4 rounded-md border border-border bg-card p-5 text-left transition-colors hover:border-primary/50 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
            <span className="text-lg font-bold">{choice.label}</span>
            <ArrowRight aria-hidden="true" className="h-4 w-4 text-accent transition-transform group-hover:translate-x-1" />
          </button>)}
      </div> : servicePrompt ? <div aria-label="Service Calibration choices" className="mt-8 grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
        {[{ label: "Yes", href: "/quote/service-calibration?items=1" }, { label: "No", href: navigation.next ?? (templateOnly ? "/quote/review" : "/quote/order-details") }].map((choice) =>
          <button key={choice.label} type="button" data-testid={`service-calibration-${choice.label.toLowerCase()}`}
            onClick={() => navigate(choice.href)}
            className="group flex min-h-32 cursor-pointer items-center justify-between gap-4 rounded-md border border-border bg-card p-5 text-left transition-colors hover:border-primary/50 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
            <span className="text-lg font-bold">{choice.label}</span>
            <ArrowRight aria-hidden="true" className="h-4 w-4 text-accent transition-transform group-hover:translate-x-1" />
          </button>)}
      </div> : showPackages ? <QuoteSoftwareOnlyPackages priceListId={priceListId} quote={quote} systemContext={systemContext} /> : step === "software-license" ? (
        <>
          <div aria-label="Software options" className={`mt-8 grid grid-cols-1 ${standaloneSoftware ? "sm:grid-cols-2" : "sm:grid-cols-3"} gap-3 sm:gap-4`}>
            {SOFTWARE_OPTIONS.map((option) => <SoftwareChoice key={option.id} option={option} focusRequest={focusItem === option.itemNumber ? search : null} onChoose={setActivePart} />)}
            {standaloneSoftware && <button type="button" data-testid="option-software-packages"
              onClick={() => navigate(`${softwareBaseHref}?packages=1`)}
              className="group flex min-h-[150px] w-full cursor-pointer items-center justify-between gap-4 rounded-md border border-border bg-card p-6 text-left transition-colors hover:border-primary/50 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
              <span className="text-xl font-bold">Software Packages</span>
              <ArrowRight aria-hidden="true" className="h-5 w-5 shrink-0 text-accent transition-transform group-hover:translate-x-1" />
            </button>}
          </div>
        </>
      ) : isSoftwareCatalogStep(step) ? <QuoteSoftwareParts key={`${step}:${computerSystemsOnly}`} step={step} priceListId={priceListId}
          computerSystemsOnly={computerSystemsOnly} onChoose={setActivePart} />
        : step === "service-calibration" ? <QuoteServiceOptions priceListId={priceListId} quote={quote} systemContext={systemContext} />
        : step === "order-details" ? <QuoteOrderDetails />
        : step !== "review" && placeholder ? <QuoteStepPlaceholder step={placeholder} /> : null}

      {step === "software-license" && !softwarePrompt && !showPackages && <QuoteRecommendedSoftware priceListId={priceListId} quote={quote} systemContext={systemContext} />}
      {step === "review" &&
        <><QuoteItems items={quote.items} priceListId={priceListId} error={quote.error} onRemove={quote.remove} /><QuoteSaveTemplate items={quote.items} /></>}

      {step === "review" && !templateOnly && <p data-testid="status-quote-flow-end" className="mt-6 text-sm text-muted-foreground">This is the final step. Quote creation is not available yet.</p>}
      {activePart && <QuoteAddItemDialog key={activePart.itemNumber} part={activePart} priceListId={priceListId} onClose={() => setActivePart(null)} onAdd={(item) => {
        const selectionStep = isSoftwareCatalogStep(step) ? step : "software-license";
        const line = { ...item, ...(systemContext?.quoteType === "new-system" && quote.activeSystemNumber ? { systemNumber: quote.activeSystemNumber } : {}), source: softwareQuoteSource(selectionStep, systemContext) };
        const added = quote.add(line);
        if (added && computerSystemsOnly) navigate("/quote/computer-system?items=1");
        return added;
      }} />}
    </QuoteStepLayout>
  );
}
