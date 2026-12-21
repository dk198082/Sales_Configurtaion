import { useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { QuoteLineOptions } from "@/components/quote-line-options";
import { QuoteDiscountForm } from "@/components/quote-discount-form";
import { currencyFor, money } from "@/lib/format";
import { PRICE_LIST_REGION, setQuoteItemServicePrice, type PriceListId, type QuoteItem } from "@/lib/quote-items";
import { type QuoteDiscount } from "@/lib/quote-discounts";
import { lineEntrySettings } from "@/lib/quote-line-policy";
import { parseServicePrice, type ServiceCurrency } from "@/lib/quote-services";
import type { useQuoteItems } from "@/hooks/use-quote-items";

const button = "cursor-pointer rounded-sm border border-border px-4 py-2 text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";

export function QuoteServiceDialog({ item, priceListId, quote, onClose }: {
  item: QuoteItem;
  priceListId: PriceListId;
  quote: Pick<ReturnType<typeof useQuoteItems>, "add" | "linePolicy">;
  onClose: () => void;
}) {
  const region = PRICE_LIST_REGION[priceListId];
  const entry = lineEntrySettings(quote.linePolicy);
  const [step, setStep] = useState<"quantity" | "price" | "options" | "discount">("quantity");
  const [quantity, setQuantity] = useState("");
  const [customQuantity, setCustomQuantity] = useState(false);
  const [price, setPrice] = useState(String(item.prices[region] ?? 0));
  const [currency, setCurrency] = useState<ServiceCurrency>(item.prices.europeAsiaCurrency === "GBP" ? "GBP" : "USD");
  const [pricedItem, setPricedItem] = useState<QuoteItem | null>(null);
  const [optional, setOptional] = useState<boolean | null>(entry.askOptional ? null : entry.optional);
  const [error, setError] = useState<string | null>(null);
  const submitted = useRef(false);
  const firstQuantity = useRef<HTMLButtonElement>(null);
  const quantityInput = useRef<HTMLInputElement>(null);
  const qty = Number(quantity);
  const validQuantity = /^\d+$/.test(quantity) && Number.isSafeInteger(qty) && qty > 0;
  const needsOptions = entry.askOptional || entry.askDiscount;
  const displayCurrency = region === "europeAsia" ? currency : currencyFor(region, item.prices);

  useEffect(() => {
    if (step === "quantity") {
      if (customQuantity) quantityInput.current?.focus();
      else firstQuantity.current?.focus();
    }
  }, [step, customQuantity]);

  function chooseQuantity(value: number) {
    if (!Number.isSafeInteger(value) || value <= 0) return;
    setQuantity(String(value));
    setError(null);
    setStep("price");
  }

  function dismiss() {
    submitted.current = true;
    onClose();
  }

  function save(priced: QuoteItem, discount: QuoteDiscount, optionalValue = optional) {
    if (submitted.current || optionalValue === null) return false;
    submitted.current = true;
    if (quote.add({ ...priced, discount, optional: optionalValue })) {
      onClose();
      return true;
    }
    submitted.current = false;
    setError("This line could not be saved. Your quantity and price have been kept. Please try again.");
    return false;
  }

  function acceptPrice(event: React.FormEvent) {
    event.preventDefault();
    if (!validQuantity || submitted.current) return;
    let priced: QuoteItem;
    try {
      const probe = { ...item, quantity: qty };
      // The shared price setter validates amounts, precision, currency and quantity × unit price.
      priced = setQuoteItemServicePrice([probe], probe, region, parseServicePrice(price), region === "europeAsia" ? currency : undefined)[0]!;
    } catch (e) {
      setError(e instanceof Error ? e.message : "Enter a valid price.");
      return;
    }
    setError(null);
    setPricedItem(priced);
    setOptional(entry.askOptional ? null : entry.optional);
    if (needsOptions) setStep("options");
    else save(priced, entry.discount, entry.optional);
  }

  return <Dialog open onOpenChange={(open) => { if (!open) dismiss(); }}>
    <DialogContent className="quote-flow sm:max-w-2xl">
      <DialogHeader>
        <DialogTitle>{step === "quantity" ? "Select Quantity" : step === "price" ? "Enter Price" : step === "options" ? "Line Options" : "Discount"}</DialogTitle>
        <DialogDescription>{item.itemNumber} — {item.description}</DialogDescription>
      </DialogHeader>
      {step !== "quantity" && <p className="text-sm">Quantity: <b>{qty}</b>
        {step !== "price" && pricedItem && <> · Unit Price: <b>{money(pricedItem.prices[region]!, currencyFor(region, pricedItem.prices))}</b></>}
      </p>}
      {step === "quantity" ? <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (validQuantity) chooseQuantity(qty); }}>
        <fieldset>
          <legend className="mb-3 text-sm font-medium">Quantity</legend>
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-6">
            {[1, 2, 3, 4, 5].map((value) => <button key={value} ref={value === 1 ? firstQuantity : undefined}
              type="button" data-testid={`option-quantity-${value}`} aria-label={`Quantity ${value}`}
              onClick={() => { setCustomQuantity(false); chooseQuantity(value); }}
              className={`${button} min-h-16 bg-card p-4 text-xl font-semibold hover:border-primary/50`}>{value}</button>)}
            <button type="button" data-testid="option-quantity-custom" aria-label="Enter a custom quantity"
              onClick={() => { setQuantity(""); setCustomQuantity(true); }}
              className={`${button} min-h-16 p-4 text-xl font-semibold ${customQuantity ? "border-primary bg-primary/10" : "bg-card"}`}>…</button>
          </div>
        </fieldset>
        {customQuantity && <div className="space-y-2">
          <label htmlFor="service-quantity" className="block text-sm font-medium">Enter Quantity</label>
          <input ref={quantityInput} id="service-quantity" data-testid="input-quote-quantity" type="text" inputMode="numeric" autoComplete="off"
            value={quantity} onChange={(e) => setQuantity(e.target.value)} className="w-full rounded-sm border border-input bg-background p-2 text-sm" />
          <p className="text-xs text-muted-foreground">Press Enter or click OK to enter the unit price.</p>
          {quantity !== "" && !validQuantity && <p role="alert" className="text-sm text-destructive">Enter a positive whole-number quantity.</p>}
        </div>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={dismiss} className={button}>Cancel</button>
          {customQuantity && <button type="submit" data-testid="button-quantity-ok" disabled={!validQuantity}
            className="cursor-pointer rounded-sm bg-primary px-4 py-2 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2">
            OK
          </button>}
        </div>
      </form> : step === "price" ? <form noValidate onSubmit={acceptPrice} className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="service-unit-price" className="text-sm font-medium">Unit Price</label>
          {region === "europeAsia" ? <select aria-label="Service currency" data-testid={`service-currency-${item.itemNumber}`}
            value={currency} onChange={(e) => { setCurrency(e.target.value as ServiceCurrency); setError(null); }}
            className="rounded-sm border border-input bg-background p-2 text-sm">
            <option value="USD">USD</option><option value="GBP">GBP</option>
          </select> : <span className="text-sm">{displayCurrency}</span>}
          <input id="service-unit-price" data-testid={`service-price-${item.itemNumber}`} type="text" inputMode="decimal" autoComplete="off"
            autoFocus value={price} onFocus={(e) => e.currentTarget.select()} aria-invalid={!!error}
            onChange={(e) => { setPrice(e.target.value); setError(null); }}
            className="w-36 rounded-sm border border-input bg-background p-2 text-right text-sm" />
        </div>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={() => { setStep("quantity"); setQuantity(""); setCustomQuantity(false); setError(null); }} className={button}>Back</button>
          <button type="button" onClick={dismiss} className={button}>Cancel</button>
          <button type="submit" data-testid="button-service-price-next" className={`${button} bg-primary text-primary-foreground hover:bg-primary/90`}>
            {needsOptions ? "Next: Line Options" : "Add to Proposal"}
          </button>
        </div>
      </form> : pricedItem && step === "options" ? <QuoteLineOptions optional={optional} showOptional={entry.askOptional} showDiscount={entry.askDiscount}
        onChooseOptional={(value) => { setOptional(value); setError(null); if (!entry.askDiscount) save(pricedItem, entry.discount, value); }}
        onChooseDiscount={(yes) => { if (optional === null) return; setError(null); if (yes) setStep("discount"); else save(pricedItem, { type: "percent", value: 0 }); }}
        onBack={() => { setStep("price"); setError(null); }} onCancel={dismiss} />
        : pricedItem && <QuoteDiscountForm currency={currencyFor(region, pricedItem.prices)} unitPrice={pricedItem.prices[region]}
          onSave={(discount) => save(pricedItem, discount)} onCancel={dismiss} submitLabel="Apply Discount"
          onBack={() => { setStep("options"); setOptional(entry.askOptional ? null : entry.optional); setError(null); }} />}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </DialogContent>
  </Dialog>;
}
