import { useRef, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { QuoteDiscountForm } from "@/components/quote-discount-form";
import { PriceCell } from "@/components/price";
import { currencyFor, type RegionKey } from "@/lib/format";
import type { QuoteItem } from "@/lib/quote-items";
import type { QuoteDiscount } from "@/lib/quote-discounts";
import { QuoteLineOptions } from "@/components/quote-line-options";
import { useQuoteDraft } from "@/hooks/quote-draft-context";
import { lineEntrySettings } from "@/lib/quote-line-policy";

export function QuoteDiscountDialog({ item, region, onAdd, onClose }: {
  item: QuoteItem; region: RegionKey; onAdd: (item: QuoteItem) => boolean; onClose: () => void;
}) {
  const submitted = useRef(false);
  const { quote } = useQuoteDraft();
  const entry = lineEntrySettings(quote.linePolicy);
  const [optional, setOptional] = useState<boolean | null>(entry.askOptional ? null : entry.optional);
  const [discountStep, setDiscountStep] = useState(false);
  const [error, setError] = useState<string | null>(null);
  function add(discount: QuoteDiscount, optionalValue = optional) {
    if (submitted.current || optionalValue === null) return false;
    submitted.current = true;
    const added = onAdd({ ...item, discount, optional: optionalValue });
    if (added) onClose();
    else {
      submitted.current = false;
      setError("This line could not be saved. Your existing quote has not changed. Please check browser storage and try again.");
    }
    return added;
  }
  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="quote-flow sm:max-w-2xl">
        <DialogHeader><DialogTitle>{discountStep ? "Discount" : "Line Options"}</DialogTitle><DialogDescription>{item.itemNumber} — {item.description}</DialogDescription></DialogHeader>
        <div className="flex flex-wrap items-center gap-4 text-sm">
          <span>Quantity: <b>{item.quantity}</b></span>
          <span>Unit Price: <PriceCell prices={item.prices} region={region} /></span>
        </div>
        {discountStep ? <QuoteDiscountForm discount={item.discount} currency={currencyFor(region, item.prices)} unitPrice={item.prices[region]}
          onCancel={onClose} submitLabel="Apply Discount" onSave={(discount) => add(discount)}
          onBack={() => { setDiscountStep(false); setOptional(entry.askOptional ? null : entry.optional); setError(null); }} />
          : <QuoteLineOptions optional={optional} showOptional={entry.askOptional} showDiscount={entry.askDiscount}
              onChooseOptional={(value) => { setOptional(value); setError(null); if (!entry.askDiscount) add(entry.discount, value); }}
              onChooseDiscount={(yes) => { if (optional === null) return; setError(null); if (yes) setDiscountStep(true); else add({ type: "percent", value: 0 }); }}
              onCancel={onClose} error={error} />}
      </DialogContent>
    </Dialog>
  );
}
