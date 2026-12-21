import { useEffect, useRef } from "react";

export function QuoteLineOptions({ optional, onChooseOptional, onChooseDiscount, onCancel, onBack, error, showOptional = true, showDiscount = true }: {
  optional: boolean | null;
  onChooseOptional: (value: boolean) => void;
  onChooseDiscount: (value: boolean) => void;
  onCancel: () => void;
  onBack?: () => void;
  error?: string | null;
  showOptional?: boolean;
  showDiscount?: boolean;
}) {
  const first = useRef<HTMLButtonElement>(null);
  useEffect(() => { first.current?.focus(); }, []);
  const box = "rounded-sm border px-3 py-2 text-left text-sm font-medium cursor-pointer transition-colors hover:border-primary/50 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  const btn = "rounded-sm border border-border px-4 py-2 text-sm cursor-pointer hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
  const locked = showOptional && optional === null;
  return (
    <div data-testid="quote-line-options" className="space-y-4">
      {showOptional && <fieldset>
        <legend className="text-sm font-medium mb-2">Optional</legend>
        <div role="radiogroup" aria-label="Optional" className="grid grid-cols-2 gap-2">
          {([true, false] as const).map((value) => (
            <button key={String(value)} ref={value ? first : undefined} type="button" role="radio" aria-checked={optional === value}
              data-testid={value ? "option-optional-yes" : "option-optional-no"} onClick={() => onChooseOptional(value)}
              className={`${box} ${optional === value ? "border-primary bg-primary/10" : "border-border bg-card"}`}>
              {value ? "Yes" : "No"}
            </button>
          ))}
        </div>
      </fieldset>}
      {showDiscount && <fieldset disabled={locked}>
        <legend className={`text-sm font-medium mb-2 ${locked ? "text-muted-foreground" : ""}`}>Add Discount</legend>
        <div className="grid grid-cols-2 gap-2">
          {([true, false] as const).map((value) => (
            <button key={String(value)} ref={!showOptional && value ? first : undefined} type="button" disabled={locked}
              data-testid={value ? "option-add-discount-yes" : "option-add-discount-no"}
              aria-label={value ? "Add discount: Yes" : "Add discount: No"} onClick={() => onChooseDiscount(value)}
              className={`${box} border-border bg-card`}>
              {value ? "Yes" : "No"}
            </button>
          ))}
        </div>
      </fieldset>}
      {error && <p role="alert" data-testid="error-line-options" className="text-sm text-destructive">{error}</p>}
      <div className="flex justify-end gap-2">
        {onBack && <button type="button" data-testid="button-back-line-options" onClick={onBack} className={btn}>Back</button>}
        <button type="button" data-testid="button-cancel-line-options" onClick={onCancel} className={btn}>Cancel</button>
      </div>
    </div>
  );
}
