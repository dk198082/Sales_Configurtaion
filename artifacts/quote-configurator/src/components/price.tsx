import type { PriceSet } from "@workspace/api-client-react";
import { currencyFor, money, type RegionKey } from "@/lib/format";
import { useVisibleRegions } from "@/hooks/use-visible-regions";
import { cn } from "@/lib/utils";

export function PriceCell({ prices, region, className, testId, showCurrencyCode = true }: { prices: PriceSet | null; region: RegionKey; className?: string; testId?: string; showCurrencyCode?: boolean }) {
  if (!prices) return <span className="text-muted-foreground/50 font-mono text-xs">—</span>;
  const cur = currencyFor(region, prices);
  const v = money(prices[region] as number | null, cur);
  if (v === null)
    return (
      <span data-testid={testId} className={cn("inline-flex items-center gap-1 font-mono text-[11px] uppercase tracking-wide text-destructive/80", className)}>
        <span className="h-1 w-1 rounded-full bg-destructive/70" /> No price
      </span>
    );
  return (
    <span data-testid={testId} className={cn("font-mono tabular-nums text-[13px] whitespace-nowrap", className)}>
      {v}
      {showCurrencyCode && <span className="ml-1 text-[10px] text-muted-foreground">{cur}</span>}
    </span>
  );
}

export function PriceGrid({ prices, id }: { prices: PriceSet; id: string }) {
  const visibleRegions = useVisibleRegions();
  return (
    <div className="grid grid-cols-2 sm:grid-cols-4 border border-border rounded-md overflow-hidden bg-card">
      {visibleRegions.map((r, i) => (
        <div key={r.key} className={cn("p-3 border-border", i > 0 && "sm:border-l", i % 2 === 1 && "border-l", i >= 2 && "border-t sm:border-t-0")}>
          <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-muted-foreground mb-1.5">{r.label}</div>
          <PriceCell prices={prices} region={r.key} className="text-base font-medium" testId={`price-${r.key}-${id}`} />
        </div>
      ))}
    </div>
  );
}
