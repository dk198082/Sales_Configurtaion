import { useId, useRef, useState, type ReactNode } from "react";
import { Pencil } from "lucide-react";
import { currencyFor, type RegionKey } from "@/lib/format";
import type { QuoteItem } from "@/lib/quote-items";
import { parseServicePrice, type ServiceCurrency } from "@/lib/quote-services";

export type SetServicePrice = (item: QuoteItem, region: RegionKey, price: number, europeAsiaCurrency?: ServiceCurrency) => boolean;

export function QuoteServicePriceEditor({ item, region, disabled, onSave, children }: {
  item: QuoteItem;
  region: RegionKey;
  disabled: boolean;
  onSave: SetServicePrice;
  children: ReactNode;
}) {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const [currency, setCurrency] = useState<ServiceCurrency>("USD");
  const [error, setError] = useState<string | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const id = useId();
  const close = () => { setEditing(false); trigger.current?.focus(); };

  return <>
    <button type="button" ref={trigger} aria-label={`Change service price for ${item.itemNumber}`}
      aria-expanded={editing} title="Change service unit price" disabled={disabled}
      data-testid={`button-preview-service-price-${item.itemNumber}`}
      onClick={() => {
        if (editing) { close(); return; }
        setValue(String(item.prices[region] ?? 0));
        setCurrency(item.prices.europeAsiaCurrency === "GBP" ? "GBP" : "USD");
        setError(null);
        setEditing(true);
      }}
      className="inline-flex cursor-pointer items-center gap-1 rounded-sm px-1 py-0.5 hover:bg-muted disabled:opacity-30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      {children}<Pencil aria-hidden="true" className="h-3 w-3 text-muted-foreground" />
    </button>
    {editing && <form noValidate data-testid="quote-service-price-editor"
      className="mt-2 w-full max-w-[240px] whitespace-normal rounded-sm border border-border bg-muted/40 p-2"
      onKeyDown={(event) => {
        if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); }
      }}
      onSubmit={(event) => {
        event.preventDefault();
        if (disabled) return;
        let price: number;
        try { price = parseServicePrice(value); }
        catch (failure) { setError(failure instanceof Error ? failure.message : "Enter a valid price."); return; }
        if (onSave(item, region, price, region === "europeAsia" ? currency : undefined)) close();
        else setError("Price could not be saved. Your entry has been kept. Try again.");
      }}>
      <label htmlFor={id} className="block text-xs font-medium">Service unit price</label>
      <div className="mt-1 flex min-w-0 items-center gap-1">
        {region === "europeAsia" ? <select aria-label={`Service price currency for ${item.itemNumber}`} value={currency} disabled={disabled}
          onChange={(event) => { setCurrency(event.target.value as ServiceCurrency); setError(null); }}
          className="h-8 rounded-sm border border-input bg-background px-1 text-xs">
          <option value="USD">USD</option><option value="GBP">GBP</option>
        </select> : <span className="text-xs">{currencyFor(region, item.prices)}</span>}
        <input id={id} type="text" inputMode="decimal" autoComplete="off" autoFocus disabled={disabled}
          aria-label={`Service unit price for ${item.itemNumber}`} aria-invalid={!!error} aria-describedby={`${id}-help`}
          data-testid="input-preview-service-price" value={value}
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => { setValue(event.target.value); setError(null); }}
          className="h-8 min-w-0 w-full rounded-sm border border-input bg-background px-2 text-right text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
      </div>
      <p id={`${id}-help`} className="mt-1 text-xs text-muted-foreground">Enter to save · Esc to cancel</p>
      {error && <p role="alert" className="mt-1 text-xs text-destructive">{error}</p>}
      <div className="mt-2 flex justify-end gap-2">
        <button type="button" onClick={close} className="rounded-sm px-2 py-1 text-xs hover:bg-muted">Cancel</button>
        <button type="submit" disabled={disabled} className="rounded-sm bg-primary px-2 py-1 text-xs text-primary-foreground hover:bg-primary/90 disabled:opacity-40">Save price</button>
      </div>
    </form>}
  </>;
}
