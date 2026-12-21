import { useEffect, useRef, useState, type FormEvent } from "react";
import { useSearch } from "wouter";
import { QuoteRemoveButton } from "@/components/quote-remove-button";
import { currencyFor, money } from "@/lib/format";
import { PRICE_LIST_REGION, type PriceListId, type QuoteSystemContext } from "@/lib/quote-items";
import { QuoteServiceDialog } from "@/components/quote-service-dialog";
import { QuotePartQuantityStatus } from "@/components/quote-part-quantity-status";
import { SERVICE_OPTIONS, createServiceQuoteItem, parseServicePrice, type ServiceCurrency, type ServiceOption } from "@/lib/quote-services";
import type { useQuoteItems } from "@/hooks/use-quote-items";
import { quoteItemSystemNumber } from "@/lib/quote-systems";

type Quote = ReturnType<typeof useQuoteItems>;

export function QuoteServiceOptions({ priceListId, quote, systemContext }: {
  priceListId: PriceListId; quote: Quote; systemContext?: QuoteSystemContext;
}) {
  const search = useSearch();
  const focusItem = new URLSearchParams(search).get("item");
  const focusRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (focusItem) {
      focusRef.current?.scrollIntoView({ block: "nearest" });
      focusRef.current?.focus({ preventScroll: true });
    }
  }, [focusItem, search]);

  return (
    <section aria-label="Service options" className="mt-6 divide-y divide-border rounded-md border border-border bg-card">
      {quote.error && <p role="alert" data-testid="service-error" className="px-4 py-2 text-sm text-destructive">{quote.error}</p>}
      {SERVICE_OPTIONS.map((option) => (
        <ServiceRow key={option.itemNumber} option={option} priceListId={priceListId} quote={quote} systemContext={systemContext}
          focused={option.itemNumber === focusItem} rowRef={option.itemNumber === focusItem ? focusRef : undefined} />
      ))}
    </section>
  );
}

function ServiceRow({ option, priceListId, quote, systemContext, focused, rowRef }: {
  option: ServiceOption; priceListId: PriceListId; quote: Quote; systemContext?: QuoteSystemContext;
  focused: boolean; rowRef?: React.RefObject<HTMLDivElement | null>;
}) {
  const region = PRICE_LIST_REGION[priceListId];
  const isEu = region === "europeAsia";
  const number = systemContext?.quoteType === "new-system" ? quote.activeSystemNumber ?? 1 : null;
  const probe = { ...createServiceQuoteItem(option, systemContext), ...(number ? { systemNumber: number } : {}) };
  const selected = quote.items.find((item) => item.itemNumber === option.itemNumber && item.configurationCode === null && quoteItemSystemNumber(item) === number);
  const savedPrice = selected?.prices[region] ?? 0;
  const savedCurrency = (selected?.prices.europeAsiaCurrency === "GBP" ? "GBP" : "USD") as ServiceCurrency;
  const [text, setText] = useState(String(savedPrice));
  const [currency, setCurrency] = useState<ServiceCurrency>(savedCurrency);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [adding, setAdding] = useState(false);
  const selectedKey = `${number ?? "other"}|${selected ? `${savedPrice}|${savedCurrency}|${region}` : "none"}`;
  useEffect(() => { setText(String(savedPrice)); setCurrency(savedCurrency); setError(null); }, [selectedKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const code = option.itemNumber;
  const displayCurrency = isEu ? currency : (selected ? currencyFor(region, selected.prices) : currencyFor(region, probe.prices));
  const dirty = selected && (text.trim() !== String(savedPrice) || (isEu && currency !== savedCurrency));

  function parse() {
    try { return parseServicePrice(text); }
    catch (e) { setError(e instanceof Error ? e.message : "Invalid price."); return null; }
  }
  function save(event?: FormEvent) {
    event?.preventDefault();
    if (!selected) return;
    setSaved(false);
    const amount = parse(); if (amount === null) return;
    if (quote.setPrice(selected, region, amount, isEu ? currency : undefined)) { setError(null); setSaved(true); }
    else setError("The price could not be saved. Your entry has been kept.");
  }

  return (
    <div ref={rowRef} tabIndex={focused ? -1 : undefined} data-testid={`service-option-${code}`}
      className={`grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-6 gap-y-2 px-4 py-3 focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary ${focused ? "bg-primary/5" : ""} ${selected ? "border-l-4 border-l-accent" : ""}`}>
      <div className="grid min-w-0 gap-2 sm:grid-cols-[110px_minmax(0,1fr)] sm:gap-4">
        <p className="break-all text-sm font-semibold">{code}</p>
        <div className="min-w-0">
          <h3 className="text-sm font-bold">{option.title}</h3>
          <QuotePartQuantityStatus items={quote.items} itemNumber={code} configurationCode={null} />
          <p className="mt-1 text-xs text-muted-foreground">{option.salesNotes}</p>
        </div>
      </div>
      {selected ? <form onSubmit={save} className="flex max-w-[140px] flex-wrap items-start justify-end gap-2 sm:max-w-xs">
        <label className="sr-only" htmlFor={`service-price-${code}`}>Price for {code}</label>
        <div className="flex items-center rounded-sm border border-input bg-background">
          {isEu ? (
            <select aria-label={`Currency for ${code}`} data-testid={`service-currency-${code}`} value={currency}
              onChange={(e) => { setCurrency(e.target.value as ServiceCurrency); setSaved(false); }}
              className="h-8 border-r border-input bg-transparent px-1 text-xs">
              <option value="USD">USD</option><option value="GBP">GBP</option>
            </select>
          ) : <span className="px-2 text-xs text-muted-foreground">{displayCurrency}</span>}
          <input id={`service-price-${code}`} data-testid={`service-price-${code}`} inputMode="decimal" value={text}
            aria-invalid={!!error} onChange={(e) => { setText(e.target.value); setSaved(false); }}
            className="h-8 w-28 bg-transparent px-2 text-right text-sm outline-none" />
        </div>
            <button type="submit" data-testid={`save-service-price-${code}`} disabled={!dirty}
              className="h-8 rounded-sm bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-40">Save price</button>
            <QuoteRemoveButton item={selected} onRemove={quote.remove}
              className="h-8 rounded-sm border border-border px-3 text-xs hover:bg-muted" />
        <div className="basis-full text-right text-xs" aria-live="polite">
          {error ? <span role="alert" data-testid={`service-price-error-${code}`} className="text-destructive">{error}</span>
            : saved ? <span data-testid={`service-price-saved-${code}`} className="text-muted-foreground">Saved {money(savedPrice, displayCurrency)}</span>
            : selected ? <span className="text-muted-foreground">Quoted {money(savedPrice, displayCurrency)}</span> : null}
        </div>
      </form> : <button type="button" data-testid={`add-service-${code}`} onClick={() => setAdding(true)}
        className="h-8 cursor-pointer whitespace-nowrap rounded-sm bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90">Add to Proposal</button>}
      {adding && <QuoteServiceDialog item={probe} priceListId={priceListId} quote={quote} onClose={() => setAdding(false)} />}
    </div>
  );
}
