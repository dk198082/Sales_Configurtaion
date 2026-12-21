import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, AlertTriangle } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useGetPart, type PartSummary } from "@workspace/api-client-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { PriceCell } from "@/components/price";
import { PRICE_LIST_REGION, quoteItemKey, type PriceListId, type QuoteItem } from "@/lib/quote-items";
import { currencyFor, money } from "@/lib/format";
import type { QuoteDiscount } from "@/lib/quote-discounts";
import { QuoteDiscountForm } from "@/components/quote-discount-form";
import { QuoteLineOptions } from "@/components/quote-line-options";
import { useQuoteDraft } from "@/hooks/quote-draft-context";
import { lineEntrySettings } from "@/lib/quote-line-policy";
import { QuoteLinePosition, type QuoteLinePlacement } from "@/components/quote-line-position";
import { firstLibraryDiscount, HORIZON_LIBRARY_CLASSIFICATION } from "@/lib/quote-libraries";
import { quoteItemSystemNumber } from "@/lib/quote-systems";
import { usePartImages } from "@/lib/part-images";
import { PartImageCarousel } from "@/components/part-image-carousel";
import { getSalesGroupsByCode } from "@/lib/sales-groups-api";
import {
  calculateAgencyFee,
  findCommissionDiscount,
  getActiveProposalSellingContext,
} from "@/lib/quote-selling-entity";

const button = "rounded-sm border border-border px-4 py-2 text-sm hover:bg-muted disabled:opacity-40";

export function QuoteAddItemDialog({ part, priceListId, onClose, onAdd, insertionLines }: {
  part: PartSummary;
  priceListId: PriceListId;
  onClose: () => void;
  onAdd: (item: QuoteItem, placement?: QuoteLinePlacement) => boolean;
  insertionLines?: QuoteItem[];
}) {
  const detail = useGetPart(part.itemNumber);
  const { images: partImages } = usePartImages(part.itemNumber);
  const { quote, quoteType } = useQuoteDraft();
  const entry = lineEntrySettings(quote.linePolicy);
  const sellingCtx = useMemo(() => getActiveProposalSellingContext(), []);
  const { isAgent, isDistributor, salesGroup } = sellingCtx;
  const salesGroupQuery = useQuery({
    queryKey: ["sales-groups-by-code", salesGroup],
    queryFn: () => getSalesGroupsByCode(salesGroup),
    enabled: (isAgent || isDistributor) && Boolean(salesGroup),
    staleTime: 5 * 60 * 1000,
  });
  const [code, setCode] = useState("");
  const [quantityStep, setQuantityStep] = useState(false);
  const [quantity, setQuantity] = useState(isAgent ? "1" : "");
  const [customQuantity, setCustomQuantity] = useState(false);
  const [agencySalesPriceText, setAgencySalesPriceText] = useState("0");
  const [agencyWarningOpen, setAgencyWarningOpen] = useState(false);
  const [discountStep, setDiscountStep] = useState(false);
  const [optionsStep, setOptionsStep] = useState(false);
  const [positionStep, setPositionStep] = useState(false);
  const [placement, setPlacement] = useState<QuoteLinePlacement | null>(null);
  const [optional, setOptional] = useState<boolean | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [libraryDefault, setLibraryDefault] = useState<QuoteDiscount>({ type: "percent", value: 0 });
  const content = useRef<HTMLDivElement>(null);
  const quantityInput = useRef<HTMLInputElement>(null);
  const agencyPriceInput = useRef<HTMLInputElement>(null);
  const firstQuantityChoice = useRef<HTMLButtonElement>(null);
  const submitted = useRef(false);
  const region = PRICE_LIST_REGION[priceListId];
  const configured = (detail.data?.configurationCount ?? part.configurationCount) > 0;
  const configuration = detail.data?.configurations.find((entry) => entry.code === code);
  const prices = configured ? configuration?.prices : detail.data?.basePrices;
  const showQuantity = !configured || quantityStep;
  const qty = Number(quantity);
  const validQuantity = /^\d+$/.test(quantity) && Number.isSafeInteger(qty) && qty > 0;
  const selectedPart = detail.data ?? part;
  const itemCommGroup = detail.data?.itemCommGroup ?? part.itemCommGroup ?? null;
  const commissionLookup = useMemo(
    () => findCommissionDiscount(salesGroupQuery.data?.items, itemCommGroup),
    [salesGroupQuery.data?.items, itemCommGroup],
  );
  const commissionDiscount = commissionLookup.discount;
  const waitingForSalesGroup = (isAgent || isDistributor) && Boolean(salesGroup) && salesGroupQuery.isLoading;
  const parsedAgencySalesPrice = useMemo(() => {
    const trimmed = agencySalesPriceText.trim();
    if (!trimmed) return 0;
    const n = Number(trimmed);
    return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0;
  }, [agencySalesPriceText]);
  const actualSalesPrice = prices ? prices[region] : null;
  const effectiveQtyForPreview = validQuantity ? qty : 1;
  const calculatedAgencyFee = useMemo(
    () =>
      isAgent
        ? calculateAgencyFee({
            actualSalesPrice,
            agencySalesPrice: parsedAgencySalesPrice,
            discountPercent: commissionDiscount,
            quantity: effectiveQtyForPreview,
          })
        : 0,
    [isAgent, actualSalesPrice, parsedAgencySalesPrice, commissionDiscount, effectiveQtyForPreview],
  );
  const distributorDefaultDiscount: QuoteDiscount = useMemo(
    () => ({ type: "percent", value: commissionDiscount }),
    [commissionDiscount],
  );
  const isLibrary = selectedPart.salesClassification3 === HORIZON_LIBRARY_CLASSIFICATION;
  const waitingForLibraries = isLibrary && quote.libraryHistoryReady === false;
  const isMachine = selectedPart.salesClassification2 === "Machine";
  const addQuantity = useCallback((value: number) => {
    if (submitted.current || waitingForLibraries || waitingForSalesGroup || !detail.data || detail.isLoading || detail.isError || !prices || !Number.isSafeInteger(value) || value <= 0 || (configured && !configuration)) return;
    if (isAgent && parsedAgencySalesPrice <= 0) {
      setAgencyWarningOpen(true);
      return;
    }
    setQuantity(String(value));
    setOptional(entry.askOptional ? null : entry.optional);
    setSaveError(null);
    if (insertionLines !== undefined) setPositionStep(true);
    else continueAfterQuantity(value);
  }, [detail.data, detail.isLoading, detail.isError, prices, configured, configuration, entry.askOptional, entry.askDiscount, entry.optional, entry.discount, onAdd, insertionLines, waitingForLibraries, waitingForSalesGroup, isLibrary, isAgent, isDistributor, parsedAgencySalesPrice, commissionDiscount, quote.items, quoteType, quote.activeSystemNumber]);

  function continueAfterQuantity(value: number, selectedPlacement = placement) {
    setOptional(entry.askOptional ? null : entry.optional);
    if (isLibrary) {
      const destination = insertionLines !== undefined
        ? insertionLines.find((line) => quoteItemKey(line) === selectedPlacement?.beforeLineKey)
        : undefined;
      const systemNumber = insertionLines !== undefined
        ? destination ? quoteItemSystemNumber(destination) : null
        : quoteType === "new-system" ? quote.activeSystemNumber : null;
      setLibraryDefault(firstLibraryDiscount(quote.items, systemNumber, quoteType));
      setPositionStep(false);
      if (entry.askOptional) setOptionsStep(true);
      else setDiscountStep(true);
    } else if (!entry.askOptional && !entry.askDiscount) {
      const initialDiscount = isDistributor ? distributorDefaultDiscount : entry.discount;
      addWithDiscount(initialDiscount, entry.optional, value, selectedPlacement);
    } else { setPositionStep(false); setOptionsStep(true); }
  }

  function addWithDiscount(discount: QuoteDiscount, optionalValue = optional, quantityValue = qty, selectedPlacement = placement) {
    if (submitted.current || optionalValue === null || !detail.data || detail.isLoading || detail.isError || !prices || !Number.isSafeInteger(quantityValue) || quantityValue <= 0 || (configured && !configuration)) return false;
    if (isAgent && parsedAgencySalesPrice <= 0) {
      setAgencyWarningOpen(true);
      return false;
    }
    submitted.current = true;
    const finalAgencyFee = isAgent
      ? calculateAgencyFee({
          actualSalesPrice: prices[region],
          agencySalesPrice: parsedAgencySalesPrice,
          discountPercent: commissionDiscount,
          quantity: quantityValue,
        })
      : undefined;
    const added = onAdd({
      itemNumber: detail.data.itemNumber, description: detail.data.description,
      configurationCode: configuration?.code ?? null, configurationName: configuration?.name ?? null,
      quantity: quantityValue, prices, discount, optional: optionalValue, horizonLibrary: isLibrary,
      ...(itemCommGroup ? { itemCommGroup } : {}),
      ...(isAgent
        ? {
            agencySalesPrice: parsedAgencySalesPrice,
            agencyFee: finalAgencyFee,
            agencyCommissionDiscount: commissionDiscount,
          }
        : {}),
      ...(isDistributor && !isLibrary ? { distributorDiscount: true } : {}),
    }, selectedPlacement ?? undefined);
    if (added) onClose();
    else {
      submitted.current = false;
      setSaveError("This line could not be saved. Check the quote error, pricing and browser storage, then try again.");
    }
    return added;
  }

  useEffect(() => {
    content.current?.scrollTo(0, 0);
    if (showQuantity && !positionStep && !optionsStep && !discountStep && !detail.isLoading && !detail.isError) firstQuantityChoice.current?.focus({ preventScroll: true });
  }, [showQuantity, positionStep, optionsStep, discountStep, detail.isLoading, detail.isError]);

  useEffect(() => {
    if (customQuantity) quantityInput.current?.focus({ preventScroll: true });
  }, [customQuantity]);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (validQuantity) addQuantity(qty);
  }

  function dismiss() {
    submitted.current = true;
    onClose();
  }

  const onQuantityView = showQuantity && !positionStep && !optionsStep && !discountStep && !waitingForLibraries && !detail.isLoading && !detail.isError && Boolean(prices);

  return (
    <Dialog open onOpenChange={(open) => { if (!open) dismiss(); }}>
      <DialogContent ref={content} className="quote-flow overflow-x-hidden sm:max-w-2xl">
        <div className={onQuantityView && partImages.length > 0 ? "grid grid-cols-1 sm:grid-cols-2 items-start gap-6 pr-6" : ""}>
          <div className="min-w-0 space-y-2">
            <DialogHeader>
              <DialogTitle>{discountStep ? isLibrary ? "Library Discount" : "Discount" : optionsStep ? "Line Options" : positionStep ? "Select Line Number" : showQuantity ? "Select Quantity" : "Select Configuration"}</DialogTitle>
              <DialogDescription>{part.itemNumber} — {part.description}</DialogDescription>
            </DialogHeader>
            {onQuantityView && prices && (
              <div className="space-y-1.5 pt-1">
                {configuration && <p className="text-sm">Configuration: <b>{configuration.code}</b>{configuration.name ? ` — ${configuration.name}` : ""}</p>}
                <div className="text-sm">Unit Price: <PriceCell prices={prices} region={region} /></div>
                {prices[region] === null && <p className="text-sm text-destructive">No price is available in this price list. This item will be added without a price.</p>}
              </div>
            )}
          </div>
          {onQuantityView && partImages.length > 0 && (
            <PartImageCarousel images={partImages} itemNumber={part.itemNumber} />
          )}
        </div>
        {isMachine && <section aria-label="Sales Notes" data-testid="selected-machine-sales-notes" className="rounded-md border border-border bg-muted/30 p-3 text-left">
          <h3 className="text-xs font-semibold mb-1">Sales Notes</h3>
          <p className="max-h-36 overflow-y-auto whitespace-pre-line break-words text-sm text-muted-foreground">{selectedPart.salesNotes?.trim() || "No sales notes available."}</p>
        </section>}
        {waitingForLibraries ? <div className="text-sm">
          {quote.libraryCatalogError ? <div role="alert">Could not load library history.
            <button type="button" onClick={() => quote.retryLibraryCatalog?.()} className={`${button} ml-3`}>Retry</button>
          </div> : <p role="status">Loading library history…</p>}
        </div> : detail.isLoading ? <p role="status" className="text-sm">Loading part…</p> : detail.isError ? (
          <div role="alert"><p className="text-sm text-destructive">Could not load this part.</p><button type="button" className={`${button} mt-3`} onClick={() => detail.refetch()}>Retry</button></div>
        ) : positionStep && insertionLines !== undefined ? (
          <div className="min-w-0 space-y-4">
            <p className="text-sm">Quantity: <b>{qty}</b>{configuration ? ` · Configuration: ${configuration.code}` : ""}</p>
            <QuoteLinePosition lines={insertionLines} selected={placement} error={saveError} needsOptions={isLibrary || entry.askOptional || entry.askDiscount}
              onChoose={(next) => { setPlacement(next); setSaveError(null); continueAfterQuantity(qty, next); }}
              onBack={() => { setPositionStep(false); setCustomQuantity(false); setQuantity(""); setSaveError(null); }}
              onCancel={dismiss} />
          </div>
        ) : (discountStep || optionsStep) && prices ? (
          <div className="space-y-4">
            {configuration && <p className="text-sm">Configuration: <b>{configuration.code}</b>{configuration.name ? ` — ${configuration.name}` : ""}</p>}
            <div className="flex flex-wrap items-center gap-4 text-sm">
              <span>Quantity: <b>{qty}</b></span>
              <span>
                {isAgent ? "Agency Sales Price: " : "Unit Price: "}
                <PriceCell prices={isAgent ? { ...prices, [region]: parsedAgencySalesPrice } : prices} region={region} />
              </span>
              {isAgent && (
                <span>
                  Agency Fee: <b>{money(calculatedAgencyFee, currencyFor(region, prices))}</b>
                </span>
              )}
            </div>
            {discountStep && isLibrary && <p className="text-sm text-muted-foreground">
              Library discounts are separate from Step 4. {libraryDefault.value === 100
                ? "The first library defaults to 100%; you can change it." : "Additional libraries default to 0%; you can change it."}
            </p>}
            {discountStep ? <QuoteDiscountForm discount={isLibrary ? libraryDefault : isDistributor ? distributorDefaultDiscount : undefined} currency={currencyFor(region, prices)} unitPrice={isAgent ? parsedAgencySalesPrice : prices[region]}
              onSave={(discount) => addWithDiscount(discount)} onCancel={dismiss} submitLabel="Apply Discount"
              onBack={() => {
                setDiscountStep(false); setOptional(entry.askOptional ? null : entry.optional); setSaveError(null);
                if (isLibrary && !entry.askOptional) {
                  setOptionsStep(false);
                  if (insertionLines !== undefined) setPositionStep(true);
                  else { setCustomQuantity(false); setQuantity(isAgent ? "1" : ""); }
                }
              }} />
              : <QuoteLineOptions optional={optional} showOptional={entry.askOptional} showDiscount={!isLibrary && entry.askDiscount}
                  onChooseOptional={(value) => {
                    setOptional(value); setSaveError(null);
                    if (isLibrary) setDiscountStep(true);
                    else if (!entry.askDiscount) addWithDiscount(isDistributor ? distributorDefaultDiscount : entry.discount, value);
                  }}
                  onChooseDiscount={(yes) => {
                    if (optional === null) return;
                    setSaveError(null);
                    if (yes) setDiscountStep(true);
                    else addWithDiscount(isDistributor ? distributorDefaultDiscount : { type: "percent", value: 0 });
                  }}
                  onCancel={dismiss} error={saveError}
                  onBack={() => {
                    setOptionsStep(false); setOptional(null); setSaveError(null);
                    if (insertionLines !== undefined) setPositionStep(true);
                    else { setCustomQuantity(false); setQuantity(isAgent ? "1" : ""); }
                  }} />}
          </div>
        ) : !showQuantity ? (
          <div className="space-y-4">
            <div aria-label="Configuration options" className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {detail.data?.configurations.map((entry) => (
                <button key={entry.code} type="button" data-testid={`option-configuration-${entry.code}`}
                  onClick={() => { setCode(entry.code); setQuantity(isAgent ? "1" : ""); setCustomQuantity(false); setQuantityStep(true); }}
                  className="group flex flex-col gap-3 rounded-md border border-border bg-card p-4 text-left transition-colors hover:border-primary/50 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
                  <span className="flex items-start justify-between gap-3">
                    <span className="font-semibold text-sm break-all">{entry.code}</span>
                    <ArrowRight aria-hidden="true" className="h-4 w-4 shrink-0 text-accent group-hover:translate-x-1 transition-transform" />
                  </span>
                  {entry.name && <span className="text-sm">{entry.name}</span>}
                  <span className="mt-auto"><PriceCell prices={entry.prices} region={region} /></span>
                </button>
              ))}
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={dismiss} className={button}>Cancel</button>
            </div>
          </div>
        ) : !prices ? <p role="alert" className="text-sm text-destructive">This part has no valid pricing record.</p> : (
          <form onSubmit={submit} className="space-y-4">
            <fieldset>
              <legend className="text-sm font-medium mb-3">Quantity</legend>
              <div className="grid grid-cols-3 sm:grid-cols-6 gap-3">
                {[1, 2, 3, 4, 5].map((value) => (
                  <button key={value} ref={value === 1 ? firstQuantityChoice : undefined} type="button"
                    data-testid={`option-quantity-${value}`} aria-label={`Quantity ${value}`} aria-pressed={!customQuantity && quantity === String(value)}
                    onClick={() => {
                      setCustomQuantity(false);
                      if (isAgent) {
                        setQuantity(String(value));
                      } else {
                        addQuantity(value);
                      }
                    }}
                    className={`min-h-16 rounded-md border p-4 text-xl font-semibold transition-colors hover:border-primary/50 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${!customQuantity && quantity === String(value) ? "border-primary bg-primary/10" : "border-border bg-card"}`}>
                    {value}
                  </button>
                ))}
                <button type="button" data-testid="option-quantity-custom" aria-label="Enter a custom quantity" aria-pressed={customQuantity}
                  onClick={() => { if (!customQuantity) setQuantity(""); setCustomQuantity(true); quantityInput.current?.focus({ preventScroll: true }); }}
                  className={`min-h-16 rounded-md border p-4 text-xl font-semibold transition-colors hover:border-primary/50 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${customQuantity ? "border-primary bg-primary/10" : "border-border bg-card"}`}>
                  …
                </button>
              </div>
            </fieldset>
            {customQuantity && <div className="space-y-2">
              <label className="block text-sm font-medium" htmlFor="quote-quantity">Enter Quantity</label>
              <input ref={quantityInput} id="quote-quantity" data-testid="input-quote-quantity" aria-describedby="quantity-enter-help" type="text" inputMode="numeric" pattern="[0-9]*" autoComplete="off" required value={quantity}
                onChange={(e) => { setQuantity(e.target.value); }}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (validQuantity) addQuantity(qty); } }}
                className="w-full rounded-sm border border-input bg-background p-2 text-sm" />
              <p id="quantity-enter-help" className="text-xs text-muted-foreground">{insertionLines !== undefined ? "Press Enter or click OK to choose a line number." : isLibrary ? "Press Enter or click OK to choose the library discount." : entry.askOptional || entry.askDiscount ? "Press Enter or click OK to continue to Line Options." : "Press Enter or click OK to add to quote."}</p>
              {quantity !== "" && !validQuantity && <p role="alert" className="text-sm text-destructive">Enter a positive whole-number quantity.</p>}
            </div>}
            {isAgent && (
              <div data-testid="section-agent-pricing" className="rounded-md border border-border bg-muted/25 p-3.5 space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold uppercase tracking-wide text-foreground" htmlFor="quote-agency-sales-price">
                      Agency Sales Price ({currencyFor(region, prices)})
                    </label>
                    <input
                      ref={agencyPriceInput}
                      id="quote-agency-sales-price"
                      data-testid="input-agency-sales-price"
                      type="number"
                      step="0.01"
                      min="0"
                      inputMode="decimal"
                      value={agencySalesPriceText}
                      onFocus={(e) => e.currentTarget.select()}
                      onChange={(e) => setAgencySalesPriceText(e.target.value)}
                      className="w-full rounded-sm border border-input bg-background px-3 py-2 text-sm font-mono tabular-nums"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="block text-xs font-semibold uppercase tracking-wide text-foreground" htmlFor="quote-agency-fee">
                      Agency Fee ({currencyFor(region, prices)})
                    </label>
                    <input
                      id="quote-agency-fee"
                      data-testid="input-agency-fee"
                      type="text"
                      readOnly
                      value={parsedAgencySalesPrice > 0 ? calculatedAgencyFee.toFixed(2) : "0"}
                      className="w-full rounded-sm border border-input bg-muted/50 px-3 py-2 text-sm font-mono tabular-nums text-foreground"
                    />
                  </div>
                </div>
                <p className="text-xs text-muted-foreground" data-testid="agent-commission-summary">
                  {waitingForSalesGroup
                    ? "Looking up Sales Group commission discount…"
                    : salesGroup
                      ? `Sales Group ${salesGroup} · ${itemCommGroup || "No commission group"} · ${commissionDiscount}% commission · Net Amount: ${money(parsedAgencySalesPrice * effectiveQtyForPreview, currencyFor(region, prices))}`
                      : `No Sales Group on Opportunity · 0% commission · Net Amount: ${money(parsedAgencySalesPrice * effectiveQtyForPreview, currencyFor(region, prices))}`}
                </p>
              </div>
            )}
            {isDistributor && !isLibrary && (
              <div data-testid="section-distributor-discount" className="rounded-md border border-border bg-muted/25 px-3.5 py-2.5 text-xs text-muted-foreground">
                {waitingForSalesGroup ? (
                  "Looking up Distributor discount from Sales Group…"
                ) : (
                  <>
                    <span className="font-semibold text-foreground">Distributor Discount: {commissionDiscount}%</span>
                    {" · "}
                    {salesGroup ? `Sales Group ${salesGroup}` : "No Sales Group on Opportunity"}
                    {" · "}
                    {itemCommGroup || "No commission group"}
                  </>
                )}
              </div>
            )}
            {saveError && <p role="alert" className="text-sm text-destructive">{saveError}</p>}
            <div className="flex justify-end gap-2">
              {configured && <button type="button" onClick={() => { setCustomQuantity(false); setQuantity(isAgent ? "1" : ""); setQuantityStep(false); }} className={button}>Back</button>}
              <button type="button" onClick={dismiss} className={button}>Cancel</button>
              {isAgent ? (
                <button type="submit" data-testid="button-agent-add-to-proposal" disabled={!validQuantity || waitingForSalesGroup}
                  className="cursor-pointer rounded-sm bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
                  Add to Proposal
                </button>
              ) : customQuantity ? (
                <button type="submit" data-testid="button-quantity-ok" disabled={!validQuantity || waitingForSalesGroup}
                  className="cursor-pointer rounded-sm bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
                  OK
                </button>
              ) : null}
            </div>
          </form>
        )}
      </DialogContent>
      {agencyWarningOpen && (
        <Dialog open onOpenChange={(open) => { if (!open) { setAgencyWarningOpen(false); setTimeout(() => agencyPriceInput.current?.focus(), 0); } }}>
          <DialogContent role="alertdialog" data-testid="dialog-agency-price-warning" className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2 text-destructive">
                <AlertTriangle aria-hidden="true" className="h-5 w-5 shrink-0" />
                Agency Sales Price Required
              </DialogTitle>
              <DialogDescription className="pt-1 text-foreground">
                Agency Sales Price should not be zero. Please enter a value greater than 0 before adding this item to the proposal.
              </DialogDescription>
            </DialogHeader>
            <div className="flex justify-end pt-2">
              <button
                type="button"
                data-testid="button-agency-warning-ok"
                onClick={() => {
                  setAgencyWarningOpen(false);
                  setTimeout(() => agencyPriceInput.current?.focus(), 0);
                }}
                className="cursor-pointer rounded-sm bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90"
              >
                OK
              </button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </Dialog>
  );
}
