import { useMemo, useState } from "react";
import { Link } from "wouter";
import { AlertTriangle, Check, Copy, Search, X } from "lucide-react";
import { getGetPartQueryKey, useGetPart } from "@workspace/api-client-react";
import { Skeleton } from "@/components/ui/skeleton";
import { PriceCell, PriceGrid } from "@/components/price";
import { useVisibleRegions } from "@/hooks/use-visible-regions";
import { CommercialText } from "@/components/commercial-text";
import { PartPlacements } from "@/components/part-placements";
import { PartImages } from "@/components/part-images";

function Field({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="py-2 border-b border-border/70 grid grid-cols-[120px_1fr] gap-3 text-[13px]">
      <dt className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground pt-0.5">{label}</dt>
      <dd className={value ? "" : "text-muted-foreground/50"}>{value || "—"}</dd>
    </div>
  );
}

export function PartDetailPanel({ itemNumber }: { itemNumber: string }) {
  const visibleRegions = useVisibleRegions();
  const { data: part, isLoading, isError, refetch } = useGetPart(itemNumber, {
    query: { enabled: !!itemNumber, queryKey: getGetPartQueryKey(itemNumber) },
  });
  const [filter, setFilter] = useState("");
  const [copied, setCopied] = useState(false);

  const configs = useMemo(() => {
    const list = part?.configurations ?? [];
    const q = filter.trim().toLowerCase();
    if (!q) return list;
    return list.filter((c) => c.code.toLowerCase().includes(q) || (c.name ?? "").toLowerCase().includes(q));
  }, [part, filter]);

  const copy = () => {
    navigator.clipboard?.writeText(itemNumber);
    setCopied(true);
    setTimeout(() => setCopied(false), 1200);
  };

  return (
    <div key={itemNumber} className="slidein relative h-full flex flex-col bg-card">
      <Link
        href="/database"
        data-testid="button-close-detail"
        aria-label="Close part details"
        className="absolute right-3.5 top-3.5 z-10 p-1.5 rounded-sm text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
      >
        <X className="h-4 w-4" />
      </Link>
      <div className="flex-1 overflow-y-auto">
        {isLoading ? (
          <div className="p-5 pr-12 space-y-3">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-7 w-3/4" />
            <Skeleton className="h-16 w-full" />
            {Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-6 w-full" />)}
          </div>
        ) : isError || !part ? (
          <div className="p-8 text-center">
            <AlertTriangle className="h-6 w-6 mx-auto text-destructive mb-3" />
            <p className="font-semibold">Part {itemNumber} not found</p>
            <p className="text-sm text-muted-foreground mt-1">Check the item number, or retry if the server was unavailable.</p>
            <button data-testid="button-retry-part" onClick={() => refetch()} className="mt-4 text-sm px-3 py-1.5 border border-border rounded-sm hover:bg-muted">Retry</button>
          </div>
        ) : (
          <div className="p-5 space-y-5">
            <div className="pr-8">
              <button onClick={copy} data-testid="button-copy-item" className="group inline-flex items-center gap-1.5 font-mono text-sm text-accent font-semibold">
                {part.itemNumber}
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5 opacity-0 group-hover:opacity-100 transition-opacity" />}
              </button>
              <h2 data-testid="text-part-description" className="text-xl font-bold tracking-tight leading-snug mt-1">{part.description}</h2>
              <div className="flex flex-wrap gap-1.5 mt-3">
                {[part.itemCategory, part.salesClassification1, part.salesUnit && `Unit: ${part.salesUnit}`].filter(Boolean).map((t) => (
                  <span key={t as string} className="font-mono text-[10.5px] px-1.5 py-0.5 bg-muted border border-border rounded-sm">{t}</span>
                ))}
              </div>
            </div>

            <section aria-labelledby="sales-notes-heading" className="border-l-[3px] border-accent bg-accent/[0.07] px-3.5 py-2.5 text-[13px] leading-relaxed">
              <h3 id="sales-notes-heading" className="font-mono text-[10px] uppercase tracking-[0.14em] text-accent font-semibold mb-1">Sales Notes</h3>
              <p data-testid="text-sales-notes" className="whitespace-pre-wrap break-words">
                {part.salesNotes?.trim() ? part.salesNotes : "No sales notes provided."}
              </p>
            </section>

            {part.basePrices && (
              <section>
                <h3 className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground mb-2">2027 list price</h3>
                <PriceGrid prices={part.basePrices} id={part.itemNumber} />
              </section>
            )}

            {part.configurations.length > 0 && (
              <section>
                <div className="flex items-end justify-between mb-2 gap-3">
                  <h3 className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
                    Configurations <span className="text-foreground">{part.configurations.length}</span>
                  </h3>
                  {part.configurations.length > 6 && (
                    <label className="relative">
                      <Search className="h-3 w-3 absolute left-2 top-1/2 -translate-y-1/2 text-muted-foreground" />
                      <input data-testid="input-filter-configs" value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter code / name" className="h-7 w-40 pl-6 pr-2 text-xs bg-background border border-input rounded-sm outline-none focus:border-accent" />
                    </label>
                  )}
                </div>
                <div className="border border-border rounded-md overflow-x-auto">
                  <table className="w-full text-[12.5px]">
                    <thead className="bg-muted/60">
                      <tr className="text-left">
                        <th className="px-2.5 py-1.5 font-mono text-[9.5px] uppercase tracking-wider text-muted-foreground font-medium">Config</th>
                        {visibleRegions.map((r) => (
                          <th key={r.key} className="px-2.5 py-1.5 font-mono text-[9.5px] uppercase tracking-wider text-muted-foreground font-medium text-right">{r.short}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {configs.map((c) => (
                        <tr key={c.code} data-testid={`row-config-${c.code}`} className="border-t border-border/70 hover:bg-accent/[0.05] transition-colors">
                          <td className="px-2.5 py-1.5 align-top">
                            <div className="font-mono text-[11.5px] font-medium">{c.code}</div>
                            <div className="text-muted-foreground text-[11.5px] leading-tight">{c.name || "Unnamed"}</div>
                          </td>
                          {visibleRegions.map((r) => (
                            <td key={r.key} className="px-2.5 py-1.5 text-right align-top"><PriceCell prices={c.prices} region={r.key} className="text-[12px]" /></td>
                          ))}
                        </tr>
                      ))}
                      {configs.length === 0 && (
                        <tr><td colSpan={5} className="px-3 py-6 text-center text-muted-foreground text-xs">No configuration matches "{filter}"</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            <section>
              <h3 className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground mb-1">Record</h3>
              <dl>
                <Field label="Sales class 1" value={part.salesClassification1} />
                <Field label="Sales class 2" value={part.salesClassification2} />
                <Field label="Sales class 3" value={part.salesClassification3} />
                <Field label="Comm group" value={part.itemCommGroup} />
                <Field label="Category" value={part.itemCategory} />
                <Field label="Test standard" value={part.testStandard} />
                <Field label="Sales unit" value={part.salesUnit} />
              </dl>
            </section>
            <PartImages itemNumber={part.itemNumber} />
            <CommercialText itemNumber={part.itemNumber} text={part.commercialText} />
            <PartPlacements itemNumber={part.itemNumber} />
          </div>
        )}
      </div>
    </div>
  );
}
