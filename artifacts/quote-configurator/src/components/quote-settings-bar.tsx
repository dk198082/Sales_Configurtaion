import { useState } from "react";
import { useQuoteDraft } from "@/hooks/quote-draft-context";
import { PRICE_LIST_REGION, type PriceListId } from "@/lib/quote-items";
import { REGIONS } from "@/lib/format";
import { DEFAULT_QUOTE_LINE_POLICY, type LineMode } from "@/lib/quote-line-policy";
import { quoteDiscountLabel } from "@/lib/quote-discounts";
import { QuoteDiscountForm } from "@/components/quote-discount-form";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const lists: { id: PriceListId; label: string }[] = [
  { id: "us", label: REGIONS[0].label }, { id: "sa", label: REGIONS[1].label },
  { id: "eu-asia", label: REGIONS[2].label }, { id: "cn", label: REGIONS[3].label },
];
const fieldClass = "flex h-10 min-w-0 items-center gap-2 rounded-md border border-border bg-card px-3 py-1";
const selectClass = "block min-w-0 flex-1 cursor-pointer bg-transparent text-sm font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring";
const labelClass = "shrink-0 whitespace-nowrap text-[10px] uppercase tracking-wider text-muted-foreground";

export function QuoteSettingsBar() {
  const { quote, priceListId, setPriceList } = useQuoteDraft();
  const [editingAll, setEditingAll] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const region = PRICE_LIST_REGION[priceListId ?? "us"];
  const [currency, setCurrency] = useState(region === "china" ? "CNY" : "USD");
  const policy = quote.linePolicy ?? DEFAULT_QUOTE_LINE_POLICY;
  const applyDiscount = (mode: LineMode) => {
    setError(null);
    if (mode === "all") {
      const current = policy.discount;
      setCurrency(region === "china" ? "CNY" : region === "europeAsia" && current.mode === "all" &&
        current.discount.type === "amount" && current.discount.currency === "GBP" ? "GBP" : "USD");
      setEditingAll(true);
    } else if (!quote.setLinePolicy({ ...policy, discount: { mode } }, { discount: true })) {
      setError("The discount setting could not be saved. Your quote has not changed.");
    }
  };

  return <section aria-label="Quote settings" data-testid="quote-settings-bar">
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
      {setPriceList ? (
        <label className={fieldClass}>
          <span className={labelClass}>Price List</span>
          <select aria-label="Price List" data-testid="select-quote-price-list"
            className={selectClass}
            value={priceListId ?? ""}
            onChange={(event) => {
              setError(null);
              if (!setPriceList(event.target.value as PriceListId)) setError("The Price List could not be saved. Your selection has not changed.");
            }}>
            {lists.map((list) => <option key={list.id} value={list.id}>{list.label}</option>)}
          </select>
        </label>
      ) : (
        <div className={fieldClass}>
          <span className={labelClass}>Price List</span>
          <span
            aria-label="Price List"
            data-testid="select-quote-price-list"
            className="block min-w-0 flex-1 truncate text-sm font-semibold text-foreground"
          >
            {lists.find((list) => list.id === priceListId)?.label ?? "—"}
          </span>
        </div>
      )}
      <div className={fieldClass}>
        <label htmlFor="quote-discount-mode" className={labelClass}>Discount</label>
        <select id="quote-discount-mode" aria-label="Discount" data-testid="select-quote-discount" className={selectClass}
          value={policy.discount.mode} onChange={(event) => applyDiscount(event.target.value as LineMode)}>
          <option value="all">All Lines{policy.discount.mode === "all" ? ` · ${quoteDiscountLabel(policy.discount.discount)}` : ""}</option>
          <option value="line">By Line</option><option value="none">None</option>
        </select>
        {policy.discount.mode === "all" && <button type="button" onClick={() => applyDiscount("all")} className="shrink-0 text-xs text-accent hover:underline">Edit</button>}
      </div>
      <label className={fieldClass}>
        <span className={labelClass}>Optional</span>
        <select aria-label="Optional" data-testid="select-quote-optional" className={selectClass} value={policy.optional}
          onChange={(event) => {
            setError(null);
            if (!quote.setLinePolicy({ ...policy, optional: event.target.value as LineMode }, { optional: true })) {
              setError("The Optional setting could not be saved. Your quote has not changed.");
            }
          }}>
          <option value="all">All Lines</option><option value="line">By Line</option><option value="none">None</option>
        </select>
      </label>
    </div>
    {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}
    <Dialog open={editingAll} onOpenChange={setEditingAll}>
      <DialogContent className="max-w-lg">
        <DialogHeader><DialogTitle>All Lines Discount</DialogTitle>
          <DialogDescription>Applies to existing and new quote lines. Library and Software Package discounts remain independent.</DialogDescription>
        </DialogHeader>
        {region === "europeAsia" && <label className="text-sm">Discount currency
          <select aria-label="Discount currency" value={currency} onChange={(event) => setCurrency(event.target.value)}
            className="ml-2 rounded-sm border border-input bg-background px-2 py-1">
            <option value="USD">USD</option><option value="GBP">GBP</option>
          </select>
        </label>}
        <QuoteDiscountForm key={`${priceListId}:${currency}:${editingAll}`} currency={currency} unitPrice={null}
          discount={policy.discount.mode === "all" ? policy.discount.discount : undefined}
          submitLabel="Apply discount" onCancel={() => setEditingAll(false)}
          onSave={(discount) => {
            const saved = quote.setLinePolicy({ ...policy, discount: { mode: "all", discount } }, { discount: true });
            if (saved) { setEditingAll(false); setError(null); }
            return saved;
          }} />
      </DialogContent>
    </Dialog>
  </section>;
}
