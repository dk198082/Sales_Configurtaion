import { useEffect, useState } from "react";
import { useLocation, useParams } from "wouter";
import { ArrowRight } from "lucide-react";
import { QuoteStepLayout } from "@/components/quote-step-layout";
import { QuoteReviewStep } from "@/components/quote-review-step";
import { DEFAULT_QUOTE_LINE_POLICY } from "@/lib/quote-line-policy";
import { ClassificationStep } from "@/components/quote-classification-step";
import { QuoteTypeStep, QuoteEtoStep, QUOTE_TYPES, isQuoteType, type QuoteTypeId } from "@/components/quote-type-step";
import { QuoteSourceStep } from "@/components/quote-source-step";
import { QuoteTemplateLoadedStep, QuoteTemplateSelectStep } from "@/components/quote-template-select-step";
import { QuotePreviousProposalSelectStep } from "@/components/quote-previous-proposal-select-step";
import { isTemplateQuote, parseQuoteFlow, QUOTE_FLOW_KEY, withTemplateQuote, type QuoteFlowState } from "@/lib/quote-flow";
import { canShowQuoteSettings, canSwitchQuoteSystems, QUOTE_LATER_STEPS, quoteTypeStartHref, quoteStepNavigation } from "@/lib/quote-steps";
import type { PriceListId, QuoteItem } from "@/lib/quote-items";
import { useQuoteItems } from "@/hooks/use-quote-items";
import { useLibraryCatalog } from "@/hooks/use-library-catalog";
import { QuoteSoftwareStep } from "@/components/quote-software-step";
import { isSoftwareStep, softwareStepNavigation } from "@/lib/quote-software";
import { QuoteDraftProvider } from "@/hooks/quote-draft-context";
import { resolveQuoteLineSource } from "@/lib/quote-line-source";
import { quoteItemSystemNumber } from "@/lib/quote-systems";
import { REGIONS } from "@/lib/format";
import { hasQuotedImpact, isImpactFamily, isPlasImpacStep, isPlasNotcherSource, PLAS_IMPAC, quotedImpactFamilies } from "@/lib/plas-impac";
import { METAL_IMPACT, hasQuotedMetalImpact } from "@/lib/quote-metal-impact";
import { HARDNESS_SYSTEM, hasQuotedHardnessMachine, isHardnessForceRangeStep, isHardnessSubclass } from "@/lib/quote-hardness";

type SourceRequest = Awaited<ReturnType<typeof resolveQuoteLineSource>> | { source: null; href: string };

const PRICE_LISTS: { id: PriceListId; region: string; currency: string; note: string }[] = [
  { id: "us", region: REGIONS[0].label, currency: "USD", note: "Domestic 2027 list, priced in US dollars." },
  { id: "sa", region: REGIONS[1].label, currency: "USD", note: "Regional 2027 list, priced in US dollars." },
  { id: "eu-asia", region: REGIONS[2].label, currency: "USD or GBP", note: "Currency is set per item on the 2027 list." },
  { id: "cn", region: REGIONS[3].label, currency: "CNY", note: "China 2027 list, priced in renminbi." },
];

export const STORAGE_KEY = "to-quote:price-list:v1";
export const CLASSIFICATION_KEY = "to-quote:classification:v1";
export const CLASSIFICATION3_KEY = "to-quote:classification3:v1";
export const QUOTE_TYPE_KEY = "to-quote:type:v1";
const isValid = (v: unknown): v is PriceListId => PRICE_LISTS.some((p) => p.id === v);

function load(): { value: PriceListId | null; quoteType: QuoteTypeId | null; classification: string | null; classification3: string | null; error: boolean } {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === null) return { value: null, quoteType: null, classification: null, classification3: null, error: false };
    if (isValid(raw)) {
      const storedType = window.localStorage.getItem(QUOTE_TYPE_KEY);
      const quoteType = isQuoteType(storedType) ? storedType : null;
      const classification = quoteType && quoteType !== "tooling-accessories" ? window.localStorage.getItem(CLASSIFICATION_KEY) : null;
      return { value: raw, quoteType, classification, classification3: quoteType === "new-system" && classification ? window.localStorage.getItem(CLASSIFICATION3_KEY) : null, error: false };
    }
    window.localStorage.removeItem(STORAGE_KEY);
    return { value: null, quoteType: null, classification: null, classification3: null, error: false };
  } catch {
    return { value: null, quoteType: null, classification: null, classification3: null, error: true };
  }
}

export default function QuotePage() {
  const [initial] = useState(load);
  const [selected, setSelected] = useState<PriceListId | null>(initial.value);
  const [quoteType, setQuoteType] = useState<QuoteTypeId | null>(initial.quoteType);
  const [classification, setClassification] = useState<string | null>(initial.classification);
  const [classification3, setClassification3] = useState<string | null>(initial.classification3);
  const { step } = useParams<{ step?: string }>();
  const libraryCatalog = useLibraryCatalog();
  const quote = useQuoteItems(selected, libraryCatalog);
  const [sourceRequest, setSourceRequest] = useState<SourceRequest | null>(null);
  const [flow, setFlowState] = useState<QuoteFlowState>(() => {
    try { return parseQuoteFlow(window.localStorage.getItem(QUOTE_FLOW_KEY)); } catch { return { kind: "new" }; }
  });
  const setFlow = (next: QuoteFlowState) => {
    try {
      if (next.kind === "new") window.localStorage.removeItem(QUOTE_FLOW_KEY);
      else window.localStorage.setItem(QUOTE_FLOW_KEY, JSON.stringify(next));
    } catch { /* The flow still applies for this page view; the storage warning covers other selections. */ }
    setFlowState(next);
  };
  async function openSource(item: QuoteItem) {
    if (!selected) throw new Error("Choose a price list before opening a line's selection.");
    let request = await resolveQuoteLineSource(item);
    const number = quoteItemSystemNumber(isPlasNotcherSource(request.source) ? { ...item, source: request.source } : item);
    if (isPlasNotcherSource(request.source) && !request.source.impactFamily) {
      const families = quotedImpactFamilies(quote.items, number);
      if (families.length === 1) request = await resolveQuoteLineSource({ ...item, source: { ...request.source, impactFamily: families[0]! } });
    }
    if (number !== null && !quote.activateSystem(number)) throw new Error("This system could not be selected. Your existing quote has not changed.");
    setSourceRequest(request);
  }
  async function switchSystem(number: number) {
    if (!quote.systemNumbers.includes(number)) throw new Error("This System is no longer available.");
    if (number === quote.activeSystemNumber) return;
    const lines = quote.items.filter((item) => quoteItemSystemNumber(item) === number);
    const representative = lines.find((item) => item.source?.kind === "machine") ??
      lines.find((item) => (item.source?.kind === "software" || item.source?.kind === "service") && item.source.system?.quoteType === "new-system");
    if (representative) await openSource(representative);
    else {
      if (!quote.activateSystem(number)) throw new Error("This System could not be selected. Your quote has not changed.");
      setSourceRequest({ source: null, href: "/quote/classification" });
    }
  }
  function addSystem() {
    if (!quote.startAnotherSystem()) throw new Error("Another System could not be started.");
    setSourceRequest({ source: null, href: "/quote/classification" });
  }
  function deleteSystem(number: number) {
    const wasActive = quote.activeSystemNumber === number;
    if (!quote.deleteSystem(number)) return false;
    if (wasActive && step !== "review") {
      setSourceRequest({ source: null, href: "/quote/classification" });
    }
    return true;
  }
  return (
    <QuoteDraftProvider value={{ quote, quoteType, classification, classification3, priceListId: step ? selected : null, openSource, switchSystem, addSystem, deleteSystem, flow,
      setPriceList: flow.kind === "template-create" ? (value) => {
        try { window.localStorage.setItem(STORAGE_KEY, value); setSelected(value); return true; }
        catch { return false; }
      } : undefined,
      systemSwitchingEnabled: canSwitchQuoteSystems(quoteType, step, quote.linePolicy !== null, flow.kind === "template-load"),
      settingsBarEnabled: canShowQuoteSettings(quoteType, step, flow.kind === "template-load"),
      setTemplateQuote: (checked) => setFlow(withTemplateQuote(flow, checked)) }}>
      <QuoteFlow quote={quote} initial={initial} selected={selected} setSelected={setSelected} sourceRequest={sourceRequest}
        quoteType={quoteType} setQuoteType={setQuoteType} classification={classification} setClassification={setClassification}
        classification3={classification3} setClassification3={setClassification3} flow={flow} setFlow={setFlow} />
    </QuoteDraftProvider>
  );
}

function QuoteFlow({ quote, initial, selected, setSelected, sourceRequest, flow, setFlow, quoteType, setQuoteType, classification, setClassification, classification3, setClassification3 }: {
  flow: QuoteFlowState;
  setFlow: (flow: QuoteFlowState) => void;
  quote: ReturnType<typeof useQuoteItems>;
  initial: ReturnType<typeof load>;
  selected: PriceListId | null;
  setSelected: (value: PriceListId) => void;
  sourceRequest: SourceRequest | null;
  quoteType: QuoteTypeId | null;
  setQuoteType: (value: QuoteTypeId | null) => void;
  classification: string | null;
  setClassification: (value: string | null) => void;
  classification3: string | null;
  setClassification3: (value: string | null) => void;
}) {
  const [storageError, setStorageError] = useState(initial.error);
  const { step } = useParams<{ step?: string }>();
  const [, navigate] = useLocation();
  const plasStep = isPlasImpacStep(step) ? step : undefined;
  const concreteBaseStep = step === "concrete-base";
  const hardnessForceRangeStep = isHardnessForceRangeStep(step) ? step : undefined;

  useEffect(() => {
    if (quoteType === "new-system") quote.ensureSystem();
  }, [quoteType, quote.activeSystemNumber]);

  useEffect(() => {
    if (quoteType === "new-system" && selected && !quote.linePolicy) {
      // Initialize entry defaults without rewriting previously quoted manual corrections.
      quote.setLinePolicy(DEFAULT_QUOTE_LINE_POLICY, {});
    }
  }, [quoteType, selected, quote.linePolicy]);

  useEffect(() => {
    try {
      if (selected) window.localStorage.setItem(STORAGE_KEY, selected);
      else window.localStorage.removeItem(STORAGE_KEY);
      if (selected && quoteType) window.localStorage.setItem(QUOTE_TYPE_KEY, quoteType);
      else window.localStorage.removeItem(QUOTE_TYPE_KEY);
      if (selected && quoteType && classification) window.localStorage.setItem(CLASSIFICATION_KEY, classification);
      else window.localStorage.removeItem(CLASSIFICATION_KEY);
      if (selected && quoteType === "new-system" && classification && classification3) window.localStorage.setItem(CLASSIFICATION3_KEY, classification3);
      else window.localStorage.removeItem(CLASSIFICATION3_KEY);
      setStorageError(false);
    } catch {
      setStorageError(true);
    }
  }, [selected, quoteType, classification, classification3]);

  useEffect(() => {
    if (!sourceRequest) return;
    const { source, href } = sourceRequest;
    if (source === null) {
      if (flow.kind === "template-load") setFlow({ kind: "new" });
      setQuoteType("new-system"); setClassification(null); setClassification3(null);
      navigate(href); return;
    }
    if (source.kind === "catalog") { navigate(href); return; }
    const system = source.kind === "machine" ? source : source.system;
    if (flow.kind === "template-load") setFlow({ kind: "new" });
    setQuoteType(system?.quoteType ?? "software");
    setClassification(system?.quoteType === "tooling-accessories" ? null : system?.classification1 ?? null);
    setClassification3(system?.quoteType === "tooling-accessories" ? null :
      isPlasNotcherSource(source) ? source.impactFamily ?? null : system?.classification3 ?? null);
    navigate(href);
  }, [sourceRequest, navigate]);

  const current = PRICE_LISTS.find((p) => p.id === selected);
  const currentType = QUOTE_TYPES.find((option) => option.id === quoteType);
  const laterStep = QUOTE_LATER_STEPS.find((entry) => entry.id === step);
  const isPlasPath = currentType?.id === "new-system" && classification === PLAS_IMPAC;
  const isMetalPath = currentType?.id === "new-system" && classification === METAL_IMPACT;
  const isHardnessPath = currentType?.id === "new-system" && classification === HARDNESS_SYSTEM;
  const templateLoadStep = flow.kind === "template-load" && (step === "order-details" || step === "review") ? step : null;
  useEffect(() => {
    if (!step && flow.kind !== "template-create") {
      navigate(current ? "/quote/source" : "/opportunities", { replace: true });
    } else if (step && !current) {
      navigate(flow.kind === "template-create" ? "/quote" : "/opportunities", { replace: true });
    } else if (step && !["source", "template", "previous", "type", "eto", "line-options", "classification", "classification3", "next", "concrete-base"].includes(step) && !laterStep && !isSoftwareStep(step) && !plasStep && !hardnessForceRangeStep) {
      navigate(flow.kind === "template-create" ? "/quote" : "/quote/source", { replace: true });
    } else if (step === "line-options") {
      navigate(currentType?.id === "new-system" ? "/quote/classification" : "/quote/review", { replace: true });
    } else if (step === "review" || templateLoadStep) {
      // A loaded template continues directly to Order Details and Review.
    } else if (step && !["source", "template", "previous", "type"].includes(step) && !currentType) {
      navigate("/quote/type", { replace: true });
    } else if (step && !["source", "template", "previous", "type", "eto"].includes(step) && currentType?.id === "eto") {
      navigate("/quote/eto", { replace: true });
    } else if (step === "eto" && currentType && currentType.id !== "eto") {
      navigate(quoteTypeStartHref(currentType.id), { replace: true });
    } else if (step === "order-details" && flow.kind === "template-create") {
      navigate("/quote/review", { replace: true });
    } else if (step === "another-system" && (currentType?.id === "tooling-accessories" || currentType?.id === "software")) {
      navigate(flow.kind === "template-create" ? "/quote/review" : "/quote/order-details", { replace: true });
    } else if (step && !["source", "template", "previous", "type"].includes(step) && currentType?.id === "tooling-accessories" && !laterStep) {
      navigate("/quote/tooling-accessories", { replace: true });
    } else if (step && !["source", "template", "previous", "type"].includes(step) && currentType?.id === "software" && !isSoftwareStep(step)) {
      navigate("/quote/software-license", { replace: true });
    } else if (isSoftwareStep(step) && !laterStep && currentType?.id !== "software") {
      navigate("/quote/type", { replace: true });
    } else if (concreteBaseStep && !isMetalPath) {
      navigate("/quote/classification", { replace: true });
    } else if (concreteBaseStep && !classification3) {
      navigate("/quote/classification3", { replace: true });
    } else if (concreteBaseStep && !hasQuotedMetalImpact(quote.items, classification3, quote.activeSystemNumber)) {
      navigate("/quote/next", { replace: true });
    } else if (hardnessForceRangeStep && !isHardnessPath) {
      navigate("/quote/classification", { replace: true });
    } else if (hardnessForceRangeStep && !isHardnessSubclass(classification3)) {
      navigate("/quote/classification3", { replace: true });
    } else if (hardnessForceRangeStep && !hasQuotedHardnessMachine(quote.items, classification3, quote.activeSystemNumber)) {
      navigate("/quote/next", { replace: true });
    } else if (plasStep && !isPlasPath) {
      navigate("/quote/classification", { replace: true });
    } else if (plasStep && !isImpactFamily(classification3)) {
      navigate("/quote/classification3", { replace: true });
    } else if (plasStep && !hasQuotedImpact(quote.items, classification3, quote.activeSystemNumber)) {
      navigate("/quote/next", { replace: true });
    } else if (step === "classification3" && currentType?.id !== "new-system") {
      navigate("/quote/classification", { replace: true });
    } else if (currentType?.id === "new-system" && laterStep && laterStep.id !== "order-details" && laterStep.id !== "review" && flow.kind !== "template-load") {
      const hasAnySystem = quote.items.some((item) => item.systemNumber !== null);
      const hasActiveSystem = quote.activeSystemNumber != null
        ? quote.items.some((item) => item.systemNumber === quote.activeSystemNumber)
        : hasAnySystem;
      if (!hasActiveSystem) {
        navigate(classification && classification3 ? "/quote/next" : classification ? "/quote/classification3" : "/quote/classification", { replace: true });
      }
    }
  }, [step, current, currentType, laterStep, templateLoadStep, flow.kind, navigate, plasStep, isPlasPath, concreteBaseStep, isMetalPath, hardnessForceRangeStep, isHardnessPath, classification, classification3, quote.items, quote.linePolicy, quote.activeSystemNumber]);

  const templateHasSystems = flow.kind === "template-load" && quote.items.some((item) => item.systemNumber !== null);
  useEffect(() => {
    if (!templateHasSystems || quoteType === "new-system") return;
    const match = quote.items.find((item) => item.systemNumber === quote.activeSystemNumber && item.source)
      ?? quote.items.find((item) => item.systemNumber !== null && item.source);
    const source = match?.source;
    const system = source && source.kind !== "catalog" ? (source.kind === "machine" ? source : source.system) : null;
    setQuoteType("new-system");
    if (!classification && system?.classification1) setClassification(system.classification1);
    if (!classification3) {
      const sc3 = source && isPlasNotcherSource(source) ? source.impactFamily ?? null : system?.classification3 ?? null;
      if (sc3) setClassification3(sc3);
    }
  }, [templateHasSystems, quoteType, quote.items, quote.activeSystemNumber, classification, classification3]);

  const isTemplateCreate = flow.kind === "template-create";

  if (step && current) {
    const priceListLabel = `${current.region} · ${current.currency}`;
    if (step === "line-options") return null;
    if (step === "order-details" && isTemplateCreate) return null;
    if (step === "review") {
      const reviewBackHref = isTemplateCreate
        ? currentType?.id === "new-system"
          ? "/quote/another-system"
          : currentType?.id === "tooling-accessories" || currentType?.id === "software"
            ? "/quote/service-calibration"
            : "/quote/type"
        : flow.kind === "template-load" || (currentType && currentType.id !== "eto")
          ? "/quote/order-details"
          : "/quote/source";
      return <QuoteReviewStep priceList={priceListLabel} priceListId={current.id}
        storageError={storageError} quoteType={flow.kind === "template-load" && !templateHasSystems ? undefined : currentType?.label}
        step={flow.kind === "template-load" ? (templateHasSystems ? 8 : 3) : currentType?.id === "software" ? softwareStepNavigation("review", !isTemplateCreate).number :
          !currentType || currentType.id === "eto" ? null :
          quoteStepNavigation(laterStep, currentType.id === "tooling-accessories" ? -2 : -1, "/quote/next", currentType.id !== "tooling-accessories", !isTemplateCreate).number}
        backHref={reviewBackHref} />;
    }
    if (step === "source") return <QuoteSourceStep
      priceList={priceListLabel}
      storageError={storageError}
      onChoose={(id) => {
        if (id === "new") setFlow({ kind: "new" });
      }}
    />;
    if (step === "previous") return <QuotePreviousProposalSelectStep
      priceList={priceListLabel}
      storageError={storageError}
      onLoaded={(proposal, items) => {
        setFlow({ kind: "template-load", templateId: proposal.id, templateName: proposal.proposalNumber });
        const systemItem = items.find((item) => item.systemNumber !== null && item.source)
          ?? items.find((item) => item.systemNumber !== null);
        if (systemItem) {
          const source = systemItem.source;
          const system = source && source.kind !== "catalog" ? (source.kind === "machine" ? source : source.system) : null;
          setQuoteType("new-system");
          setClassification(system?.classification1 ?? null);
          setClassification3(source && isPlasNotcherSource(source) ? source.impactFamily ?? null : system?.classification3 ?? null);
        } else {
          setQuoteType(null); setClassification(null); setClassification3(null);
        }
        navigate("/quote/order-details");
      }}
    />;
    if (step === "template") return <QuoteTemplateSelectStep priceList={priceListLabel} storageError={storageError}
      onLoaded={(template, items) => {
        setFlow({ kind: "template-load", templateId: template.id, templateName: template.name });
        const systemItem = items.find((item) => item.systemNumber !== null && item.source)
          ?? items.find((item) => item.systemNumber !== null);
        if (systemItem) {
          const source = systemItem.source;
          const system = source && source.kind !== "catalog" ? (source.kind === "machine" ? source : source.system) : null;
          setQuoteType("new-system");
          setClassification(system?.classification1 ?? null);
          setClassification3(source && isPlasNotcherSource(source) ? source.impactFamily ?? null : system?.classification3 ?? null);
        } else {
          setQuoteType(null); setClassification(null); setClassification3(null);
        }
        navigate("/quote/order-details");
      }} />;
    if (templateLoadStep && flow.kind === "template-load") return <QuoteTemplateLoadedStep step={templateLoadStep}
      templateName={flow.templateName} priceList={priceListLabel} priceListId={current.id} storageError={storageError} />;
    if (step === "type") return <QuoteTypeStep
      priceList={`${current.region} · ${current.currency}`}
      storageError={storageError}
      isTemplate={isTemplateCreate}
      backHref={isTemplateCreate ? "/quote" : "/quote/source"}
      onChoose={(value) => {
        if (value === "new-system" && !quote.ensureSystem()) return;
        if (value !== quoteType || value === "tooling-accessories" || value === "eto") { setClassification(null); setClassification3(null); }
        setQuoteType(value);
        navigate(quoteTypeStartHref(value));
        window.scrollTo(0, 0);
      }}
    />;
    if (!currentType) return null;
    if (step === "line-options") return null;
    if (currentType.id === "eto") return step === "eto" ? <QuoteEtoStep
      priceList={`${current.region} · ${current.currency}`} storageError={storageError} /> : null;
    if (step === "eto") return null;
    if (currentType.id === "software") {
      if (!isSoftwareStep(step)) return null;
      return <QuoteSoftwareStep key={step} step={step}
        priceList={`${current.region} · ${current.currency}`}
        priceListId={current.id} storageError={storageError} quote={quote} />;
    }
    if (currentType.id === "tooling-accessories" && !laterStep) return null;
    if (plasStep && (!isPlasPath || !hasQuotedImpact(quote.items, classification3, quote.activeSystemNumber))) return null;
    if (concreteBaseStep && (!isMetalPath || !hasQuotedMetalImpact(quote.items, classification3, quote.activeSystemNumber))) return null;
    if (hardnessForceRangeStep && (!isHardnessPath || !hasQuotedHardnessMachine(quote.items, classification3, quote.activeSystemNumber))) return null;
    if (isSoftwareStep(step) && !laterStep) return null;
    if (step === "classification3" && currentType.id !== "new-system") return null;
    return <ClassificationStep
      priceList={`${current.region} · ${current.currency}`}
      priceListId={current.id}
      quote={quote}
      quoteType={currentType.label}
      quoteTypeId={currentType.id}
      isNewSystem={currentType.id === "new-system"}
      classification={classification}
      classification3={classification3}
      selectingClassification3={step === "classification3"}
      next={step === "next" || !!laterStep || !!plasStep || concreteBaseStep || !!hardnessForceRangeStep}
      laterStep={laterStep}
      plasStep={plasStep}
      concreteBaseStep={concreteBaseStep}
      hardnessForceRangeStep={hardnessForceRangeStep}
      onNavigate={navigate}
      storageError={storageError}
      onChoose={(value) => { setClassification(value); setClassification3(null); navigate(currentType.id === "new-system" ? "/quote/classification3" : "/quote/next"); window.scrollTo(0, 0); }}
      onChooseClassification3={(value) => { setClassification3(value); navigate("/quote/next"); }}
      onInvalidClassification3={() => { setClassification3(null); navigate("/quote/classification3", { replace: true }); }}
      onInvalidSelection={() => { setClassification(null); setClassification3(null); navigate("/quote/classification", { replace: true }); }}
    />;
  }

  if (!isTemplateCreate) return null;

  const choosePriceList = (id: PriceListId) => {
    if (id !== selected) { setClassification(null); setClassification3(null); setQuoteType(null); }
    setSelected(id);
    navigate("/quote/type");
    window.scrollTo(0, 0);
  };

  return (
    <QuoteStepLayout
      step={null}
      title="Which 2027 price list does this template use?"
      backHref="/templates"
      backLabel="Back to Templates"
      hideReturnToStart
      storageError={storageError}>
      <fieldset className="mt-8">
        <legend className="sr-only">2027 price list</legend>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
          {PRICE_LISTS.map((p) => {
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => choosePriceList(p.id)}
                data-testid={`option-pricelist-${p.id}`}
                className="group relative cursor-pointer overflow-hidden rounded-md border border-border bg-card p-5 sm:p-6 min-h-[150px] flex flex-col text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 transition-colors hover:border-primary/50 hover:shadow-md"
              >
                <div className="flex items-start justify-between gap-4">
                  <span className="text-xl font-bold tracking-tight">{p.region}</span>
                  <ArrowRight aria-hidden="true" className="h-4 w-4 text-accent group-hover:translate-x-1 transition-transform" />
                </div>
                <span className="mt-auto pt-3 text-sm font-semibold text-muted-foreground">2027</span>
                <div className="pt-2 flex items-end justify-between gap-3">
                  <span className="text-xs text-muted-foreground leading-snug max-w-[70%]">{p.note}</span>
                  <span className="shrink-0 font-mono text-xs font-semibold px-2 py-1 rounded-sm border bg-muted border-border text-foreground">
                    {p.currency}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </fieldset>

    </QuoteStepLayout>
  );
}
