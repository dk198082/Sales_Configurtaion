import { useEffect } from "react";
import { ArrowRight, AlertTriangle } from "lucide-react";
import { useGetQuoteClassifications } from "@workspace/api-client-react";
import { Skeleton } from "@/components/ui/skeleton";
import { QuoteMachineParts } from "@/components/quote-machine-parts";
import { QuoteStepPlaceholder } from "@/components/quote-step-placeholder";
import { quoteStepNavigation, type LaterQuoteStep } from "@/lib/quote-steps";
import { QuoteStepLayout } from "@/components/quote-step-layout";
import { QuoteItems } from "@/components/quote-items";
import { QuoteContinueStep } from "@/components/quote-continue-step";
import type { MachineQuoteType, PriceListId } from "@/lib/quote-items";
import type { useQuoteItems } from "@/hooks/use-quote-items";
import { useMachineClassification3 } from "@/hooks/use-machine-classification3";
import { machineSelectionTitle, sortSystemTypeOptions, systemTypeLabel } from "@/lib/machine-classifications";
import { QuoteSoftwareStep } from "@/components/quote-software-step";
import { QuoteToolingStep } from "@/components/quote-tooling-step";
import { QuoteHdtToolingStep } from "@/components/quote-hdt-tooling-step";
import { QuotePlasticToolingStep } from "@/components/quote-plastic-tooling-step";
import { QuoteMfiToolingStep } from "@/components/quote-mfi-tooling-step";
import { QuoteModelToolingStep } from "@/components/quote-model-tooling-step";
import { isModelToolingSystem } from "@/lib/quote-model-tooling";
import { QuoteHorizontalToolingStep } from "@/components/quote-horizontal-tooling-step";
import { QuoteTorsionToolingStep } from "@/components/quote-torsion-tooling-step";
import { QuoteMetalImpactStep } from "@/components/quote-metal-impact-step";
import { METAL_IMPACT, hasQuotedMetalImpact } from "@/lib/quote-metal-impact";
import { QuoteHardnessForceRangeStep } from "@/components/quote-hardness-force-range-step";
import { QuoteHardnessToolingStep } from "@/components/quote-hardness-tooling-step";
import { HARDNESS_SYSTEM, hasQuotedHardnessMachine, isHardnessSubclass, type HardnessForceRangeStep } from "@/lib/quote-hardness";
import { QuoteServiceOptions } from "@/components/quote-service-options";
import { isSoftwareCatalogStep } from "@/lib/quote-software";
import { hasQuotedImpact, isImpactFamily, isNotcherFamily, machineAddedHref, PLAS_IMPAC, type PlasImpacStep } from "@/lib/plas-impac";
import { quoteItemSystemNumber } from "@/lib/quote-systems";
import { QuoteNotcherChoices } from "@/components/quote-notcher-choices";
import { QuoteSaveTemplate } from "@/components/quote-save-template";
import { useQuoteDraft } from "@/hooks/quote-draft-context";
import { isTemplateQuote } from "@/lib/quote-flow";
import { QuoteOrderDetails } from "@/components/quote-order-details";

type Props = {
  priceList: string;
  priceListId: PriceListId;
  quote: ReturnType<typeof useQuoteItems>;
  quoteType: string;
  quoteTypeId: MachineQuoteType;
  isNewSystem: boolean;
  classification: string | null;
  classification3: string | null;
  selectingClassification3: boolean;
  next: boolean;
  laterStep?: LaterQuoteStep;
  storageError: boolean;
  plasStep?: PlasImpacStep;
  concreteBaseStep?: boolean;
  hardnessForceRangeStep?: HardnessForceRangeStep;
  onNavigate: (href: string) => void;
  onChoose: (value: string) => void;
  onChooseClassification3: (value: string) => void;
  onInvalidClassification3: () => void;
  onInvalidSelection: () => void;
};

export function ClassificationStep({ priceList, priceListId, quote, quoteType, quoteTypeId, isNewSystem, classification, classification3, selectingClassification3, next, laterStep, storageError, onChoose, onChooseClassification3, onInvalidClassification3, onInvalidSelection, plasStep, concreteBaseStep, hardnessForceRangeStep, onNavigate }: Props) {
  const isToolingOnly = quoteTypeId === "tooling-accessories";
  const isOrderDetails = laterStep?.id === "order-details";
  const skipClassificationCheck = isToolingOnly || isOrderDetails;
  const isPlasPath = isNewSystem && classification === PLAS_IMPAC;
  const isMetalPath = isNewSystem && classification === METAL_IMPACT;
  const isHardnessPath = isNewSystem && classification === HARDNESS_SYSTEM;
  const options = useGetQuoteClassifications({ query: { staleTime: 60_000, enabled: !skipClassificationCheck } });
  const validSelection = !!classification && !!options.data?.some((option) => option.label === classification);
  const needsClassification3 = isNewSystem && !isOrderDetails && (selectingClassification3 || next);
  const options3 = useMachineClassification3(classification, needsClassification3 && validSelection);
  const validSelection3 = !!classification3 && !!options3.data?.includes(classification3);
  const ready = skipClassificationCheck || (validSelection && (!isNewSystem || validSelection3));
  const { flow } = useQuoteDraft();
  const templateOnly = isTemplateQuote(flow);
  const navigation = quoteStepNavigation(
    laterStep,
    isToolingOnly ? -2 : isNewSystem ? -1 : 0,
    isToolingOnly ? "/quote/type" : isPlasPath ? "/quote/notcher" : "/quote/next",
    !isToolingOnly,
    !templateOnly,
  );
  const sourceContext = { quoteType: quoteTypeId, classification1: isToolingOnly ? null : classification!, classification3: isNewSystem ? classification3 : null };
  const hasActiveSystem = quote.activeSystemNumber != null
    ? quote.items.some((item) => quoteItemSystemNumber(item) === quote.activeSystemNumber)
    : quote.items.some((item) => item.systemNumber !== null);
  const hasImpact = hasQuotedImpact(quote.items, classification3, quote.activeSystemNumber);
  const hasMetalImpact = hasQuotedMetalImpact(quote.items, classification3, quote.activeSystemNumber);
  const hasHardnessMachine = hasQuotedHardnessMachine(quote.items, classification3, quote.activeSystemNumber);
  const hasNotcher = quote.items.some((item) => item.source?.kind === "machine" && item.source.quoteType === "new-system" &&
    item.source.classification1 === PLAS_IMPAC && isNotcherFamily(item.source.classification3) && quoteItemSystemNumber(item) === quote.activeSystemNumber);
  const nextHref = laterStep?.id === "another-system" ? null : laterStep ? navigation.next :
    plasStep ? (plasStep !== "notcher" && hasNotcher ? "/quote/tooling-accessories" : null) :
    isPlasPath ? (hasImpact ? "/quote/notcher" : null) :
    isMetalPath ? (hasMetalImpact ? "/quote/concrete-base" : null) :
    isHardnessPath ? (hasHardnessMachine ? "/quote/force-range" : null) :
    isNewSystem ? (hasActiveSystem ? "/quote/tooling-accessories" : null) : "/quote/tooling-accessories";
  const nextTitle = laterStep ? navigation.nextTitle : isPlasPath && !plasStep ? "Include Notcher?" : isMetalPath ? "Include Concrete Base?" : isHardnessPath ? "Include Force Range Extension?" : "Select Tooling/Accessories";

  useEffect(() => {
    if (!skipClassificationCheck && (next || selectingClassification3) && options.data && !validSelection) onInvalidSelection();
  }, [skipClassificationCheck, next, selectingClassification3, options.data, validSelection, onInvalidSelection]);
  useEffect(() => {
    if (!isOrderDetails && next && needsClassification3 && validSelection && options3.data && !validSelection3) onInvalidClassification3();
  }, [isOrderDetails, next, needsClassification3, validSelection, options3.data, validSelection3, onInvalidClassification3]);

  if (ready && laterStep && (laterStep.id === "software" || laterStep.id === "service-calibration" || isSoftwareCatalogStep(laterStep.id))) {
    return <QuoteSoftwareStep key={laterStep.id} step={laterStep.id === "software" ? "software-license" : laterStep.id}
      priceList={priceList} priceListId={priceListId} storageError={storageError} quote={quote}
      navigationOverride={{ ...navigation, title: laterStep.title }} quoteTypeLabel={quoteType}
      systemContext={sourceContext} />;
  }

  if (isToolingOnly && laterStep?.id === "tooling-accessories") {
    return <QuoteToolingStep priceListId={priceListId} storageError={storageError} quote={quote} />;
  }
  if (ready && isNewSystem && classification === "HDT" && classification3 && laterStep?.id === "tooling-accessories") {
    return <QuoteHdtToolingStep priceListId={priceListId} storageError={storageError} quote={quote} modelType={classification3} />;
  }
  if (ready && isPlasPath && isImpactFamily(classification3) && laterStep?.id === "tooling-accessories") {
    return <QuotePlasticToolingStep priceListId={priceListId} storageError={storageError} quote={quote} modelType={classification3} />;
  }
  if (ready && isNewSystem && classification === "MFI" && classification3 && laterStep?.id === "tooling-accessories") {
    return <QuoteMfiToolingStep priceListId={priceListId} storageError={storageError} quote={quote} modelType={classification3} />;
  }
  if (ready && isNewSystem && classification === "Horizontal" && classification3 && laterStep?.id === "tooling-accessories") {
    return <QuoteHorizontalToolingStep priceListId={priceListId} storageError={storageError} quote={quote} modelType={classification3} />;
  }
  if (ready && isNewSystem && classification === "Torsion" && classification3 && laterStep?.id === "tooling-accessories") {
    return <QuoteTorsionToolingStep priceListId={priceListId} storageError={storageError} quote={quote} modelType={classification3} />;
  }
  if (ready && isMetalPath && classification3 && (concreteBaseStep || laterStep?.id === "tooling-accessories")) {
    return <QuoteMetalImpactStep key={concreteBaseStep ? "concrete-base" : "accessories"}
      stage={concreteBaseStep ? "concrete-base" : "accessories"} priceListId={priceListId} storageError={storageError}
      quote={quote} modelType={classification3} />;
  }
  if (ready && isHardnessPath && isHardnessSubclass(classification3) && hardnessForceRangeStep) {
    return <QuoteHardnessForceRangeStep key={hardnessForceRangeStep} stage={hardnessForceRangeStep}
      priceListId={priceListId} storageError={storageError} quote={quote} modelType={classification3} />;
  }
  if (ready && isHardnessPath && isHardnessSubclass(classification3) && laterStep?.id === "tooling-accessories") {
    return <QuoteHardnessToolingStep priceListId={priceListId} storageError={storageError} quote={quote} modelType={classification3} />;
  }
  if (ready && isNewSystem && isModelToolingSystem(classification) && classification3 && laterStep?.id === "tooling-accessories") {
    return <QuoteModelToolingStep systemType={classification} priceListId={priceListId} storageError={storageError} quote={quote} modelType={classification3} />;
  }

  return (
    <QuoteStepLayout
      systemNumber={isNewSystem && laterStep?.id !== "review" && laterStep?.id !== "order-details" ? quote.activeSystemNumber : undefined}
       step={laterStep ? navigation.number : 1}
      title={laterStep?.title ?? (plasStep === "notcher" ? "Include Notcher?" : plasStep ? "Select Notcher" :
        selectingClassification3 ? "Select Model Type" : next ? machineSelectionTitle(classification) : "Select System Type")}
      backHref={laterStep ? navigation.back : plasStep === "notcher" ? "/quote/next" : plasStep ? "/quote/notcher" :
         selectingClassification3 ? "/quote/classification" : next ? (isNewSystem ? "/quote/classification3" : "/quote/classification") : "/quote/type"}
      context={[
        { label: "Price List", value: priceList, testId: "text-quote-pricelist" },
        { label: "Quote Type", value: quoteType, testId: "text-quote-type" },
        ...(!isToolingOnly && (next || selectingClassification3) && validSelection ? [{ label: "Sales Classification 1", value: classification! }] : []),
        ...(next && isNewSystem && validSelection3 ? [{ label: "Sales Classification 3", value: classification3!, testId: "text-quote-sc3" }] : []),
      ]}
      storageError={storageError}
      nextAction={next && ready && (skipClassificationCheck || !options.isError) && (!needsClassification3 || !options3.isError) && nextHref
        ? { href: nextHref, title: nextTitle! } : undefined}>

      {(!skipClassificationCheck && options.isLoading) || (needsClassification3 && validSelection && options3.isLoading) ? (
        <div aria-label="Loading classifications" className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {Array.from({ length: 6 }, (_, i) => <Skeleton key={i} className="h-32 w-full" />)}
        </div>
      ) : !skipClassificationCheck && options.isError ? (
        <div role="alert" className="mt-8 p-5 rounded-md border border-destructive/40 bg-card">
          <p className="flex items-center gap-2 text-destructive"><AlertTriangle className="h-4 w-4" /> Could not load classifications.</p>
          <button data-testid="button-retry-classifications" type="button" onClick={() => options.refetch()} className="mt-3 px-3 py-2 border border-border rounded-sm hover:bg-muted">Retry</button>
        </div>
      ) : needsClassification3 && options3.isError ? (
        <div role="alert" className="mt-8 p-5 rounded-md border border-destructive/40 bg-card">
          <p className="text-sm text-destructive">Could not load Sales Classification 3 options.</p>
          <button type="button" onClick={() => options3.refetch()} className="mt-3 px-3 py-2 border border-border rounded-sm hover:bg-muted">Retry</button>
        </div>
      ) : selectingClassification3 && validSelection ? (
        options3.data?.length ? <div aria-label="Sales Classification 3 options" className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
          {options3.data.map((value) => <button key={value} type="button" data-testid={`option-sc3-${value}`} onClick={() => onChooseClassification3(value)}
            className="group text-left rounded-md border border-border bg-card p-5 min-h-32 flex items-center justify-between gap-3 transition-colors hover:border-primary/50 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
            <span className="text-lg font-bold">{value}</span>
            <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0 text-accent group-hover:translate-x-1 transition-transform" />
          </button>)}
        </div> : <p className="mt-8 p-6 rounded-md border border-border bg-card text-sm text-muted-foreground">No Sales Classification 3 options are available for these Machine parts.</p>
      ) : plasStep && ready ? (
        plasStep !== "notcher" && isImpactFamily(classification3) ?
          <QuoteMachineParts key={`notchers:${classification3}`} quoteTypeId={quoteTypeId} classification={PLAS_IMPAC} notchersOnly
            impactFamily={classification3} systemNumber={quote.activeSystemNumber} priceListId={priceListId} quoteItems={quote.items} onAdd={quote.add} /> :
          <QuoteNotcherChoices onInclude={(yes) => onNavigate(yes ? "/quote/notcher-type" : "/quote/tooling-accessories")} />
      ) : next && ready ? (
        laterStep ? (
          laterStep.id === "review"
            ? <><QuoteItems items={quote.items} priceListId={priceListId} error={quote.error} onRemove={quote.remove} /><QuoteSaveTemplate items={quote.items} /></>
            : laterStep.id === "another-system"
              ? <QuoteContinueStep addAnotherHref={isToolingOnly ? "/quote/tooling-accessories" : "/quote/classification"} onAddAnother={isNewSystem ? quote.startAnotherSystem : undefined} nextSystemNumber={Math.max(0, ...(quote.systemNumbers ?? [])) + 1} skipOrderDetails={templateOnly} />
              : laterStep.id === "service-calibration"
                ? <QuoteServiceOptions priceListId={priceListId} quote={quote}
                    systemContext={sourceContext} />
              : laterStep.id === "order-details" ? <QuoteOrderDetails /> : <QuoteStepPlaceholder step={laterStep} />
        ) :
          <QuoteMachineParts key={JSON.stringify([classification, classification3])} quoteTypeId={quoteTypeId} systemNumber={isNewSystem ? quote.activeSystemNumber : undefined} classification={classification!} classification3={isNewSystem ? classification3 : undefined} priceListId={priceListId} quoteItems={quote.items} onAdd={quote.add}
            onAdded={() => onNavigate(machineAddedHref(quoteTypeId, classification, classification3))} />
      ) : !next && !selectingClassification3 && options.data?.length ? (
        <div aria-label="Sales Classification 1 options" className="mt-8 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
          {sortSystemTypeOptions(options.data).map((option) => (
            <button key={option.label} type="button" data-testid={`option-sc1-${option.label}`}
              onClick={() => onChoose(option.label)}
              className="group text-left rounded-md border border-border bg-card p-5 min-h-32 flex flex-col justify-between transition-colors hover:border-primary/50 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
              <span className="flex justify-between items-center gap-3">
                <span className="text-lg font-bold">{systemTypeLabel(option.label)}</span>
                <ArrowRight aria-hidden="true" className="h-4 w-4 text-accent group-hover:translate-x-1 transition-transform" />
              </span>
              <span className="text-xs text-muted-foreground mt-4">{option.count} System {option.count === 1 ? "Option" : "Options"}</span>
            </button>
          ))}
        </div>
      ) : !next && !selectingClassification3 ? (
        <p data-testid="status-no-classifications" className="mt-8 p-6 rounded-md border border-border bg-card text-sm text-muted-foreground">
          No Sales Classification 1 options have a part with Sales Classification 2 set to Machine.
        </p>
      ) : null}

      {laterStep?.id === "review" && !templateOnly && ready && (isToolingOnly || !options.isError) && <p data-testid="status-quote-flow-end" className="mt-6 text-sm text-muted-foreground">This is the final step. Quote creation is not available yet.</p>}

    </QuoteStepLayout>
  );
}
