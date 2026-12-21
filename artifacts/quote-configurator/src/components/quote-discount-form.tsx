import { useId, useState } from "react";
import { parseQuoteDiscount, quoteDiscountError, type QuoteDiscount } from "@/lib/quote-discounts";

type Mode = QuoteDiscount["type"];

export function QuoteDiscountForm({ discount, currency, unitPrice, onSave, onCancel, onBack, submitLabel = "Save discount", disabled = false, compact = false }: {
  discount?: QuoteDiscount;
  currency: string;
  unitPrice: number | null;
  onSave: (discount: QuoteDiscount) => boolean;
  onCancel: () => void;
  onBack?: () => void;
  submitLabel?: string;
  disabled?: boolean;
  compact?: boolean;
}) {
  const staleCurrency = discount?.type === "amount" && discount.currency !== currency ? discount.currency : null;
  const [mode, setMode] = useState<Mode>(discount?.type ?? "percent");
  const [value, setValue] = useState(staleCurrency ? "" : String(discount?.value ?? 0));
  const [error, setError] = useState<string | null>(null);
  const id = useId();

  function save() {
    if (disabled) return;
    let next: QuoteDiscount;
    try { next = parseQuoteDiscount(mode, value, currency); }
    catch (e) { setError(e instanceof Error ? e.message : "Enter a valid discount."); return; }
    const problem = quoteDiscountError(next, unitPrice, currency);
    if (problem) { setError(problem); return; }
    setError(null);
    if (!onSave(next)) setError("Discount could not be saved. The previous discount has not changed. Press Enter to retry.");
  }

  const text = compact ? "text-xs" : "text-sm";
  const btn = `rounded-sm border border-border ${compact ? "px-2 py-1 text-xs" : "px-4 py-2 text-sm"} cursor-pointer hover:bg-muted disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring`;
  const options: { type: Mode; label: string; testid: string }[] = [
    { type: "percent", label: "Percent (%)", testid: "option-discount-percent" },
    { type: "amount", label: `Amount per quantity (${currency})`, testid: "option-discount-amount" },
  ];

  return (
    <form noValidate data-testid="quote-discount-form"
      className={compact ? "mt-2 rounded-sm border border-border bg-muted/40 p-2" : "space-y-4"}
      onSubmit={(event) => { event.preventDefault(); save(); }}
      onKeyDown={(event) => {
        if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onCancel(); }
      }}>
      <fieldset disabled={disabled}>
        <legend className={`${text} font-medium ${compact ? "mb-1" : "mb-2"}`}>Discount</legend>
        <div role="radiogroup" aria-label="Discount type" className="grid grid-cols-2 gap-2">
          {options.map((option) => (
            <button key={option.type} type="button" role="radio" aria-checked={mode === option.type} data-testid={option.testid}
              onClick={() => { setMode(option.type); setError(null); }}
              className={`rounded-sm border text-left font-medium cursor-pointer transition-colors hover:border-primary/50 disabled:cursor-not-allowed disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${compact ? "px-2 py-1 text-xs" : "px-3 py-2 text-sm"} ${mode === option.type ? "border-primary bg-primary/10" : "border-border bg-card"}`}>
              {option.label}
            </button>
          ))}
        </div>
      </fieldset>
      <div className={`flex items-center gap-2 ${compact ? "mt-2" : ""}`}>
        <label htmlFor={id} className={`${text} font-medium whitespace-nowrap`}>{mode === "percent" ? "Discount %" : `Discount ${currency} / unit`}</label>
        <input id={id} data-testid="input-discount-value" type="text" inputMode="decimal" autoComplete="off" autoFocus
          aria-describedby={`${id}-help`} aria-invalid={!!error} disabled={disabled} value={value}
          onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => { setValue(event.target.value); setError(null); }}
          className={`min-w-0 rounded-sm border border-input bg-background px-2 py-1 text-right ${text} outline-none focus-visible:ring-2 focus-visible:ring-ring ${compact ? "w-24" : "w-32"}`} />
        <span className={`${text} text-muted-foreground`}>{mode === "percent" ? "%" : currency}</span>
      </div>
      {staleCurrency && !error && <p role="status" data-testid="status-discount-currency" className={`mt-1 ${text} text-destructive`}>
        Saved discount was in {staleCurrency}. Re-enter it in {currency}; currencies are not converted.
      </p>}
      <p id={`${id}-help`} className="mt-1 text-xs text-muted-foreground">Enter to save · Esc to cancel</p>
      {error && <p role="alert" data-testid="error-discount" className={`mt-1 ${text} text-destructive`}>{error}</p>}
      <div className={`flex justify-end gap-2 ${compact ? "mt-2" : ""}`}>
        {onBack && <button type="button" data-testid="button-back-discount" onClick={onBack} disabled={disabled} className={btn}>Back</button>}
        <button type="button" data-testid="button-cancel-discount" onClick={onCancel} className={btn}>Cancel</button>
        <button type="submit" data-testid="button-save-discount" disabled={disabled} className={`${btn} bg-primary text-primary-foreground hover:bg-primary/90`}>{submitLabel}</button>
      </div>
    </form>
  );
}
