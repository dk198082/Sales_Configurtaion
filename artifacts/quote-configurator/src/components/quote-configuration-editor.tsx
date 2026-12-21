import { useState } from "react";
import { Pencil } from "lucide-react";
import { useGetPart } from "@workspace/api-client-react";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { PriceCell } from "@/components/price";
import { PRICE_LIST_REGION, type PriceListId, type QuoteItem } from "@/lib/quote-items";
import { quoteLinePricing } from "@/lib/quote-discounts";
import type { SetQuoteConfiguration } from "@/lib/quote-configurations";

export function QuoteConfigurationEditor({ item, priceListId, onSave, disabled = false, prefix = "Config", size = "sm" }: {
  item: QuoteItem;
  priceListId: PriceListId | null;
  onSave?: SetQuoteConfiguration;
  disabled?: boolean;
  prefix?: string;
  size?: "sm" | "md";
}) {
  const [open, setOpen] = useState(false);
  const text = `${prefix} ${item.configurationCode}${item.configurationName ? ` — ${item.configurationName}` : ""}`;
  const textSize = size === "md" ? "text-sm" : "text-xs";
  if (item.configurationCode === null) return null;
  if (!onSave || !priceListId) return <p className={`mt-0.5 break-words ${textSize}`}>{text}</p>;
  return <Dialog open={open} onOpenChange={setOpen}>
    <DialogTrigger asChild>
      <button type="button" data-testid="button-change-configuration"
        aria-label={`Change configuration for ${item.itemNumber} configuration ${item.configurationCode}`}
        title="Change configuration" disabled={disabled}
        className={`mt-0.5 inline-flex cursor-pointer items-start gap-1 rounded-sm text-left ${textSize} text-muted-foreground hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40`}>
        <span className="break-words">{text}</span><Pencil aria-hidden="true" className={size === "md" ? "mt-1 h-3.5 w-3.5 shrink-0" : "mt-0.5 h-3 w-3 shrink-0"} />
      </button>
    </DialogTrigger>
    {open && <ConfigurationPicker item={item} priceListId={priceListId} onSave={onSave} onClose={() => setOpen(false)} />}
  </Dialog>;
}

function ConfigurationPicker({ item, priceListId, onSave, onClose }: {
  item: QuoteItem;
  priceListId: PriceListId;
  onSave: SetQuoteConfiguration;
  onClose: () => void;
}) {
  const [selected, setSelected] = useState(item.configurationCode);
  const [error, setError] = useState<string | null>(null);
  const detail = useGetPart(item.itemNumber, { query: { staleTime: 0, refetchOnMount: "always" } });
  const region = PRICE_LIST_REGION[priceListId];
  const configuration = detail.data?.configurations.find((entry) => entry.code === selected);
  const problem = configuration && region ? quoteLinePricing({ ...item, prices: configuration.prices }, region).problem : null;
  return <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Change Configuration</DialogTitle>
          <DialogDescription>{item.itemNumber} — {item.description}. Quantity, discount, Optional setting and System stay unchanged.</DialogDescription>
        </DialogHeader>
        {detail.isLoading || detail.isFetching ? <p role="status" className="text-sm">Loading configurations…</p> :
          detail.isError ? <div role="alert" className="text-sm text-destructive">
            Could not load configurations. Your quote has not changed.
            <button type="button" onClick={() => detail.refetch()} className="ml-2 underline">Retry</button>
          </div> : !detail.data?.configurations.length ? <p className="text-sm">No configurations are currently available for this item.</p> :
          <div role="group" aria-label="Available configurations" className="grid max-h-[55dvh] grid-cols-1 gap-3 overflow-y-auto sm:grid-cols-2">
            {detail.data.configurations.map((entry) => <button type="button" key={entry.code}
              aria-pressed={selected === entry.code} data-testid={`configuration-choice-${entry.code}`}
              onClick={() => { setSelected(entry.code); setError(null); }}
              className={`rounded-sm border p-4 text-left text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${selected === entry.code ? "border-primary bg-primary/5" : "border-border hover:bg-muted"}`}>
              <span className="block font-semibold">{entry.code}{entry.code === item.configurationCode ? " · Current" : ""}</span>
              {entry.name && <span className="mt-1 block text-xs text-muted-foreground">{entry.name}</span>}
              <span className="mt-2 block"><PriceCell prices={entry.prices} region={region} /></span>
            </button>)}
          </div>}
        {problem && <p role="alert" className="text-sm text-destructive">{problem} The existing discount will be kept and flagged for review.</p>}
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        <DialogFooter>
          <button type="button" onClick={onClose} className="rounded-sm border border-border px-4 py-2 text-sm hover:bg-muted">Cancel</button>
          <button type="button" disabled={detail.isLoading || detail.isFetching || detail.isError || !configuration || selected === item.configurationCode}
            onClick={() => {
              if (!detail.data || !configuration) return;
              if (onSave(item, detail.data, configuration.code)) onClose();
              else setError("The configuration could not be saved. Your quote has not changed. Please try again.");
            }}
            className="rounded-sm bg-primary px-4 py-2 text-sm text-primary-foreground hover:bg-primary/90 disabled:opacity-40">
            Save configuration
          </button>
        </DialogFooter>
      </DialogContent>;
}
