import { useRef, useState } from "react";
import { Pencil } from "lucide-react";
import { QuoteQuantityEditor } from "@/components/quote-quantity-editor";
import { QuoteDiscountForm } from "@/components/quote-discount-form";
import { quoteItemKey, type QuoteItem } from "@/lib/quote-items";
import { currencyFor, type RegionKey } from "@/lib/format";
import { effectiveUnitPrice, quoteDiscountLabel, type QuoteDiscount } from "@/lib/quote-discounts";

const fieldClass = "inline-flex cursor-pointer items-center gap-2 rounded-sm px-2 py-1 text-sm hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring";
const lineLabel = (item: QuoteItem) => `${item.itemNumber}${item.configurationCode ? ` configuration ${item.configurationCode}` : ""}`;

export function ReviewQuantityField({ item, onSave }: {
  item: QuoteItem;
  onSave: (item: QuoteItem, quantity: number) => boolean;
}) {
  const [editing, setEditing] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = () => { setEditing(false); trigger.current?.focus(); };
  return <>
    <button type="button" ref={trigger} data-testid={`button-review-quantity-${quoteItemKey(item)}`}
      aria-label={`Change quantity for ${lineLabel(item)}`} aria-expanded={editing}
      onClick={() => setEditing(!editing)} className={fieldClass}>
      {item.quantity} <Pencil aria-hidden="true" className="h-3 w-3 text-muted-foreground" />
    </button>
    {editing && <div className="min-w-[270px]">
      <QuoteQuantityEditor item={item} disabled={false} showSaveButton onSave={onSave} onCancel={close} />
    </div>}
  </>;
}

export function ReviewDiscountField({ item, region, onSave }: {
  item: QuoteItem;
  region: RegionKey;
  onSave: (item: QuoteItem, region: RegionKey, discount: QuoteDiscount) => boolean;
}) {
  const [editing, setEditing] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = () => { setEditing(false); trigger.current?.focus(); };
  return <>
    <button type="button" ref={trigger} data-testid={`button-review-discount-${quoteItemKey(item)}`}
      aria-label={`Change discount for ${lineLabel(item)}`} aria-expanded={editing}
      onClick={() => setEditing(!editing)} className={fieldClass}>
      {quoteDiscountLabel(item.discount, false)} <Pencil aria-hidden="true" className="h-3 w-3 text-muted-foreground" />
    </button>
    {editing && <div className="min-w-[300px]">
      <QuoteDiscountForm compact discount={item.discount} currency={currencyFor(region, item.prices)} unitPrice={effectiveUnitPrice(item, region)}
        onCancel={close} onSave={(discount) => {
          if (!onSave(item, region, discount)) return false;
          close(); return true;
        }} />
    </div>}
  </>;
}
