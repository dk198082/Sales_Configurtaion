import { useId, useState } from "react";
import type { QuoteItem } from "@/lib/quote-items";

export function QuoteQuantityEditor({ item, disabled, onSave, onCancel, showSaveButton = false }: {
  item: QuoteItem;
  disabled: boolean;
  onSave: (item: QuoteItem, quantity: number) => boolean;
  onCancel: () => void;
  showSaveButton?: boolean;
}) {
  const [value, setValue] = useState(String(item.quantity));
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  const quantity = Number(value);
  const valid = /^\d+$/.test(value) && Number.isSafeInteger(quantity) && quantity > 0;

  return (
    <form noValidate data-testid="quote-quantity-editor" className="mt-2 rounded-sm border border-border bg-muted/40 p-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (disabled) return;
        if (!valid) { setError("Enter a positive whole-number quantity."); return; }
        if (onSave(item, quantity)) onCancel();
        else setError("Quantity could not be saved. The previous quantity has not changed. Press Enter to retry.");
      }}
      onKeyDown={(event) => {
        if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onCancel(); }
      }}>
      <div className="flex items-center gap-2">
        <label htmlFor={id} className="text-xs font-medium">Quantity</label>
        <input id={id} data-testid="input-preview-quantity" type="text" inputMode="numeric" autoComplete="off"
          aria-label={`Quantity for ${item.itemNumber}${item.configurationCode ? ` configuration ${item.configurationCode}` : ""}`}
          aria-describedby={`${id}-help`} aria-invalid={!!error || !valid} disabled={disabled} autoFocus
          value={value} onFocus={(event) => event.currentTarget.select()}
          onChange={(event) => { setValue(event.target.value); setError(null); }}
          className="min-w-0 w-20 rounded-sm border border-input bg-background px-2 py-1 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        <button type="button" onClick={onCancel} className="ml-auto rounded-sm p-1 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Cancel</button>
        <button type="submit" data-testid="button-quantity-ok" disabled={disabled} className="cursor-pointer whitespace-nowrap rounded-sm bg-primary px-2.5 py-1 text-xs font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-40">{showSaveButton ? "Save quantity" : "OK"}</button>
      </div>
      <p id={`${id}-help`} className="mt-1 text-xs text-muted-foreground">Enter or OK to save · Esc to cancel</p>
      {error && <p role="alert" className="mt-1 text-xs text-destructive">{error}</p>}
    </form>
  );
}
