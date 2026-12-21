import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { QuoteLinePosition, type QuoteLinePlacement } from "@/components/quote-line-position";
import { QuoteLineOptions } from "@/components/quote-line-options";
import { useQuoteDraft } from "@/hooks/quote-draft-context";
import { lineEntrySettings } from "@/lib/quote-line-policy";
import { PRICE_LIST_REGION, type PriceListId, type QuoteItem } from "@/lib/quote-items";
import { createCustomQuoteItem, type CustomItemKind } from "@/lib/quote-custom-items";
import { parseServicePrice, type ServiceCurrency } from "@/lib/quote-services";
import { parseQuoteDiscount, quoteDiscountError, quoteDiscountLabel, type QuoteDiscount } from "@/lib/quote-discounts";
import { currencyFor, money } from "@/lib/format";

const button = "cursor-pointer rounded-sm border border-border px-4 py-2 text-sm hover:bg-muted disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function QuoteCustomItemDialog({ kind, itemNumber, priceListId, insertionLines, initialEtoRequestNumber, pendingCompletion = false, onClose, onAdd }: {
  kind: CustomItemKind;
  itemNumber: string;
  priceListId: PriceListId;
  insertionLines: QuoteItem[];
  initialEtoRequestNumber?: string;
  pendingCompletion?: boolean;
  onClose: () => void;
  onAdd: (item: QuoteItem, placement: QuoteLinePlacement) => boolean;
}) {
  const { quote } = useQuoteDraft();
  const region = PRICE_LIST_REGION[priceListId];
  const entry = lineEntrySettings(quote.linePolicy);
  const policyDiscount = quote.linePolicy?.discount;
  const initialDiscountType: QuoteDiscount["type"] =
    policyDiscount?.mode === "all" ? policyDiscount.discount.type : "percent";
  const initialDiscountValue =
    policyDiscount?.mode === "all"
      ? String(policyDiscount.discount.value)
      : policyDiscount?.mode === "line"
        ? ""
        : "0";
  const initialCurrency: ServiceCurrency =
    region === "europeAsia" &&
    policyDiscount?.mode === "all" &&
    policyDiscount.discount.type === "amount" &&
    policyDiscount.discount.currency === "GBP"
      ? "GBP"
      : "USD";
  const [step, setStep] = useState<"details" | "position" | "options">("details");
  const [displayItemNumber, setDisplayItemNumber] = useState("");
  const [description, setDescription] = useState("");
  const [etoRequestNumber, setEtoRequestNumber] = useState(initialEtoRequestNumber ?? "");
  const [unitPrice, setUnitPrice] = useState("");
  const [currency, setCurrency] = useState<ServiceCurrency>(initialCurrency);
  const [discountType, setDiscountType] = useState<QuoteDiscount["type"]>(initialDiscountType);
  const [discountValue, setDiscountValue] = useState(initialDiscountValue);
  const [quantity, setQuantity] = useState("1");
  const [customQuantity, setCustomQuantity] = useState(false);
  const [placement, setPlacement] = useState<QuoteLinePlacement | null>(null);
  const [optional, setOptional] = useState<boolean | null>(entry.askOptional ? null : entry.optional);
  const [parsedPrice, setParsedPrice] = useState<number | null>(null);
  const [parsedDiscount, setParsedDiscount] = useState<QuoteDiscount>({ type: "percent", value: 0 });
  const isPendingEto = kind === "eto" && pendingCompletion;
  const [validationError, setValidationError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const submitted = useRef(false);
  const quantityInput = useRef<HTMLInputElement>(null);
  const displayInput = useRef<HTMLInputElement>(null);

  const qty = Number(quantity);
  const validQuantity = /^\d+$/.test(quantity) && Number.isSafeInteger(qty) && qty > 0;
  const label = kind === "tbc" ? "TBC" : "ETO";
  const displayCurrency = region === "europeAsia"
    ? currency
    : currencyFor(region, { unitedStates: null, southAmerica: null, europeAsia: null, europeAsiaCurrency: null, china: null });

  useEffect(() => {
    if (step === "details") {
      displayInput.current?.focus({ preventScroll: true });
    }
  }, [step]);

  useEffect(() => {
    if (customQuantity) {
      quantityInput.current?.focus({ preventScroll: true });
    }
  }, [customQuantity]);

  function dismiss() {
    submitted.current = true;
    onClose();
  }

  function submitDetails(event: React.FormEvent) {
    event.preventDefault();
    if (kind === "eto") {
      if (!etoRequestNumber.trim()) {
        setValidationError("Enter an ETO Request Number.");
        return;
      }
    } else if (!displayItemNumber.trim()) {
      setValidationError("Enter a Display Item Number.");
      return;
    }
    if (!isPendingEto && !description.trim()) {
      setValidationError("Enter a custom description.");
      return;
    }
    if (!validQuantity) {
      setValidationError("Enter a positive whole-number quantity.");
      return;
    }
    let priceAmount: number | null = null;
    if (unitPrice.trim()) {
      try {
        priceAmount = parseServicePrice(unitPrice);
      } catch (error) {
        setValidationError(error instanceof Error ? error.message : "Enter a valid unit price.");
        return;
      }
      if (!Number.isSafeInteger(Math.round(priceAmount * 100) * qty)) {
        setValidationError("The line total is too large. Enter a smaller price or quantity.");
        return;
      }
    } else if (!isPendingEto) {
      setValidationError("Enter a Unit Price (0 is allowed).");
      return;
    }

    let discount: QuoteDiscount = { type: "percent", value: 0 };
    if (priceAmount !== null) {
      if (!discountValue.trim()) {
        setValidationError("Enter a Discount (0 is allowed).");
        return;
      }
      try {
        discount = parseQuoteDiscount(discountType, discountValue, displayCurrency);
      } catch (error) {
        setValidationError(error instanceof Error ? error.message : "Enter a valid discount.");
        return;
      }
      const discountProblem = quoteDiscountError(discount, priceAmount, displayCurrency);
      if (discountProblem) {
        setValidationError(discountProblem);
        return;
      }
    }
    setParsedPrice(priceAmount);
    setParsedDiscount(discount);
    setValidationError(null);
    setSaveError(null);
    setStep("position");
  }

  function commitAdd(optionalValue: boolean, selectedPlacement: QuoteLinePlacement) {
    if (submitted.current) return false;
    submitted.current = true;
    try {
      const item = createCustomQuoteItem({
        kind,
        itemNumber,
        ...(kind === "eto" ? { etoRequestNumber } : { displayItemNumber }),
        description,
        quantity: qty,
        region,
        unitPrice: parsedPrice,
        discount: parsedDiscount,
        ...(region === "europeAsia" ? { europeAsiaCurrency: currency } : {}),
        optional: optionalValue,
      });
      const added = onAdd(item, selectedPlacement);
      if (added) {
        onClose();
        return true;
      }
      submitted.current = false;
      setSaveError("This line could not be saved. Check browser storage and try again.");
      return false;
    } catch (error) {
      submitted.current = false;
      setSaveError(error instanceof Error ? error.message : "This line could not be saved.");
      return false;
    }
  }

  function handlePlacement(nextPlacement: QuoteLinePlacement) {
    setPlacement(nextPlacement);
    setSaveError(null);
    if (entry.askOptional) {
      setOptional(null);
      setStep("options");
    } else {
      commitAdd(entry.optional, nextPlacement);
    }
  }

  return (
    <Dialog open onOpenChange={(open) => { if (!open) dismiss(); }}>
      <DialogContent className="quote-flow overflow-x-hidden sm:max-w-2xl" data-testid={`custom-item-dialog-${kind}`}>
        <DialogHeader>
          <DialogTitle>
            {step === "details" ? `Add ${label} Item` : step === "position" ? "Select Line Number" : "Line Options"}
          </DialogTitle>
          <DialogDescription>
            Line Item Number: <b>{itemNumber}</b>
            {step !== "details" && (kind === "eto" ? etoRequestNumber.trim() : displayItemNumber.trim())
              ? ` · ${kind === "eto" ? "ETO Request Number" : "Document Item Number"}: ${kind === "eto" ? etoRequestNumber.trim() : displayItemNumber.trim()}`
              : ""}
          </DialogDescription>
        </DialogHeader>

        {step === "details" ? (
          <form onSubmit={submitDetails} noValidate className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <span className="block text-sm font-medium">Item Number</span>
                <div
                  data-testid="custom-item-number-value"
                  className="flex h-9 items-center rounded-sm border border-border bg-muted/50 px-3 font-mono text-sm font-semibold text-foreground"
                >
                  {itemNumber}
                </div>
              </div>
              {kind === "eto" ? (
                <div className="space-y-1.5">
                  <label htmlFor="custom-eto-request-number" className="block text-sm font-medium">
                    ETO Request Number <span className="text-destructive">*</span>
                  </label>
                  <input
                    ref={displayInput}
                    id="custom-eto-request-number"
                    data-testid="input-custom-eto-request-number"
                    type="text"
                    autoComplete="off"
                    required
                    value={etoRequestNumber}
                    onChange={(e) => { setEtoRequestNumber(e.target.value); setValidationError(null); }}
                    placeholder="ETO Request Number shown on document"
                    className="h-9 w-full rounded-sm border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                  <p className="text-xs text-muted-foreground">Shown on the printed proposal document instead of {itemNumber}.</p>
                </div>
              ) : (
                <div className="space-y-1.5">
                  <label htmlFor="custom-display-item-number" className="block text-sm font-medium">
                    Display Item Number <span className="text-destructive">*</span>
                  </label>
                  <input
                    ref={displayInput}
                    id="custom-display-item-number"
                    data-testid="input-custom-display-item-number"
                    type="text"
                    autoComplete="off"
                    required
                    value={displayItemNumber}
                    onChange={(e) => { setDisplayItemNumber(e.target.value); setValidationError(null); }}
                    placeholder="Item number shown on document"
                    className="h-9 w-full rounded-sm border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                  <p className="text-xs text-muted-foreground">Shown on the printed proposal document instead of {itemNumber}.</p>
                </div>
              )}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="custom-description" className="block text-sm font-medium">
                Description {!isPendingEto && <span className="text-destructive">*</span>}
              </label>
              <input
                id="custom-description"
                data-testid="input-custom-description"
                type="text"
                autoComplete="off"
                required={!isPendingEto}
                value={description}
                onChange={(e) => { setDescription(e.target.value); setValidationError(null); }}
                placeholder={isPendingEto ? "Optional now — enter later once ETO Request is completed" : `Enter custom ${label} item description`}
                className="h-9 w-full rounded-sm border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor="custom-unit-price" className="block text-sm font-medium">
                  Unit Price {!isPendingEto && <span className="text-destructive">*</span>}
                </label>
                <div className="flex items-center gap-2">
                  {region === "europeAsia" ? (
                    <select
                      aria-label="Unit price currency"
                      data-testid="select-custom-currency"
                      value={currency}
                      onChange={(e) => { setCurrency(e.target.value as ServiceCurrency); setValidationError(null); }}
                      className="h-9 rounded-sm border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <option value="USD">USD</option>
                      <option value="GBP">GBP</option>
                    </select>
                  ) : (
                    <span className="flex h-9 items-center rounded-sm border border-border bg-muted/50 px-2.5 text-xs font-medium text-muted-foreground">
                      {displayCurrency}
                    </span>
                  )}
                  <input
                    id="custom-unit-price"
                    data-testid="input-custom-unit-price"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    required={!isPendingEto}
                    value={unitPrice}
                    onChange={(e) => { setUnitPrice(e.target.value); setValidationError(null); }}
                    placeholder={isPendingEto ? "Entered after ETO completion" : "0.00"}
                    className="h-9 w-full rounded-sm border border-input bg-background px-3 text-right text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="custom-discount" className="block text-sm font-medium">
                  Discount {!isPendingEto && <span className="text-destructive">*</span>}
                </label>
                <div className="flex items-center gap-2">
                  <select
                    aria-label="Discount type"
                    data-testid="select-custom-discount-type"
                    value={discountType}
                    onChange={(e) => { setDiscountType(e.target.value as QuoteDiscount["type"]); setValidationError(null); }}
                    className="h-9 rounded-sm border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <option value="percent">%</option>
                    <option value="amount">{displayCurrency} / unit</option>
                  </select>
                  <input
                    id="custom-discount"
                    data-testid="input-custom-discount"
                    type="text"
                    inputMode="decimal"
                    autoComplete="off"
                    required={!isPendingEto}
                    value={discountValue}
                    onChange={(e) => { setDiscountValue(e.target.value); setValidationError(null); }}
                    placeholder="0"
                    className="h-9 w-full rounded-sm border border-input bg-background px-3 text-right text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                </div>
              </div>
            </div>

            <fieldset>
              <legend className="mb-2 text-sm font-medium">Quantity <span className="text-destructive">*</span></legend>
              <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
                {[1, 2, 3, 4, 5].map((value) => (
                  <button
                    key={value}
                    type="button"
                    data-testid={`option-quantity-${value}`}
                    aria-label={`Quantity ${value}`}
                    aria-pressed={!customQuantity && quantity === String(value)}
                    onClick={() => { setCustomQuantity(false); setQuantity(String(value)); setValidationError(null); }}
                    className={`min-h-14 cursor-pointer rounded-md border p-3 text-lg font-semibold transition-colors hover:border-primary/50 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${!customQuantity && quantity === String(value) ? "border-primary bg-primary/10" : "border-border bg-card"}`}
                  >
                    {value}
                  </button>
                ))}
                <button
                  type="button"
                  data-testid="option-quantity-custom"
                  aria-label="Enter a custom quantity"
                  aria-pressed={customQuantity}
                  onClick={() => { if (!customQuantity) setQuantity(""); setCustomQuantity(true); setValidationError(null); }}
                  className={`min-h-14 cursor-pointer rounded-md border p-3 text-lg font-semibold transition-colors hover:border-primary/50 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ${customQuantity ? "border-primary bg-primary/10" : "border-border bg-card"}`}
                >
                  …
                </button>
              </div>
            </fieldset>

            {customQuantity && (
              <div className="space-y-1.5">
                <label className="block text-sm font-medium" htmlFor="custom-quote-quantity">Enter Quantity</label>
                <input
                  ref={quantityInput}
                  id="custom-quote-quantity"
                  data-testid="input-quote-quantity"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  autoComplete="off"
                  required
                  value={quantity}
                  onChange={(e) => { setQuantity(e.target.value); setValidationError(null); }}
                  className="w-full rounded-sm border border-input bg-background p-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
                {quantity !== "" && !validQuantity && (
                  <p role="alert" className="text-sm text-destructive">Enter a positive whole-number quantity.</p>
                )}
              </div>
            )}

            {validationError && <p role="alert" className="text-sm text-destructive">{validationError}</p>}

            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={dismiss} className={button}>Cancel</button>
              <button
                type="submit"
                data-testid="button-custom-item-continue"
                className="cursor-pointer rounded-sm bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                Continue
              </button>
            </div>
          </form>
        ) : step === "position" ? (
          <div className="min-w-0 space-y-4">
            <p className="text-sm">
              Quantity: <b>{qty}</b> · Unit Price: <b>{parsedPrice === null ? "Pending ETO completion" : money(parsedPrice, displayCurrency)}</b>
              {parsedPrice !== null && <> · Discount: <b>{quoteDiscountLabel(parsedDiscount)}</b></>}
              {kind === "eto" && etoRequestNumber.trim() ? ` · ETO Request #: ${etoRequestNumber.trim()}` : ""}
            </p>
            <QuoteLinePosition
              lines={insertionLines}
              selected={placement}
              error={saveError}
              needsOptions={entry.askOptional}
              onChoose={handlePlacement}
              onBack={() => { setStep("details"); setSaveError(null); }}
              onCancel={dismiss}
            />
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-sm">
              Quantity: <b>{qty}</b> · Unit Price: <b>{parsedPrice === null ? "Pending ETO completion" : money(parsedPrice, displayCurrency)}</b>
              {parsedPrice !== null && <> · Discount: <b>{quoteDiscountLabel(parsedDiscount)}</b></>}
            </p>
            <QuoteLineOptions
              optional={optional}
              showOptional={entry.askOptional}
              showDiscount={false}
              onChooseOptional={(value) => {
                setOptional(value);
                setSaveError(null);
                if (placement) commitAdd(value, placement);
              }}
              onChooseDiscount={() => {}}
              onBack={() => { setStep("position"); setOptional(null); setSaveError(null); }}
              onCancel={dismiss}
              error={saveError}
            />
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
