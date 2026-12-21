import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { getGetPartQueryKey, getListPartsQueryKey, useGetPart, useListParts, type PartSummary } from "@workspace/api-client-react";

export type PickedPart = { itemNumber: string; description: string; configurationCode: string | null; configurationName: string | null };

const btn = "cursor-pointer rounded-sm border border-border px-2.5 py-1 text-xs font-medium transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

export function SoftwarePackagePartSearch({ onAdd, testIdPrefix = "package" }: {
  onAdd: (part: PickedPart, quantity: number) => void | boolean;
  testIdPrefix?: "package" | "template";
}) {
  const [text, setText] = useState("");
  const [search, setSearch] = useState("");
  const [picked, setPicked] = useState<PartSummary | null>(null);
  useEffect(() => { const t = setTimeout(() => setSearch(text.trim()), 250); return () => clearTimeout(t); }, [text]);
  const params = { search, page: 1, pageSize: 12 };
  const parts = useListParts(params, { query: { enabled: search.length > 0, queryKey: getListPartsQueryKey(params) } });

  if (picked) return <PickConfiguration part={picked} testIdPrefix={testIdPrefix} onCancel={() => setPicked(null)} onAdd={(p, q) => {
    if (onAdd(p, q) === false) return;
    setPicked(null); setText(""); setSearch("");
  }} />;

  return (
    <div className="rounded-sm border border-border bg-background">
      <label className="flex items-center gap-2 px-2 border-b border-border focus-within:ring-2 focus-within:ring-ring">
        <Search className="h-3.5 w-3.5 text-muted-foreground" />
        <span className="sr-only">Search catalog</span>
        <input data-testid={`input-${testIdPrefix}-part-search`} value={text} onChange={(e) => setText(e.target.value)} placeholder="Search P/N, description, configuration"
          className="h-8 flex-1 bg-transparent text-sm outline-none" />
      </label>
      {search && (
        <ul className="max-h-64 overflow-y-auto divide-y divide-border">
          {parts.isLoading ? <li className="px-3 py-2 text-xs text-muted-foreground">Searching…</li>
            : parts.isError ? <li role="alert" className="px-3 py-2 text-xs text-destructive">Catalog search failed. <button type="button" className="underline cursor-pointer" onClick={() => parts.refetch()}>Retry</button></li>
            : (parts.data?.items.length ?? 0) === 0 ? <li className="px-3 py-2 text-xs text-muted-foreground">No catalog matches.</li>
            : parts.data!.items.map((p) => (
              <li key={p.itemNumber}>
                <button type="button" data-testid={`button-pick-part-${p.itemNumber}`} onClick={() => setPicked(p)}
                  className="flex w-full cursor-pointer items-baseline gap-3 px-3 py-1.5 text-left text-sm transition-colors hover:bg-muted focus-visible:bg-muted focus-visible:outline-none">
                  <span className="font-mono font-semibold shrink-0">{p.itemNumber}</span>
                  <span className="min-w-0 flex-1 truncate text-muted-foreground">{p.description}</span>
                  <span className="shrink-0 text-[11px] text-muted-foreground">{p.salesClassification3 ?? ""}{p.configurationCount > 0 ? ` · ${p.configurationCount} config` : ""}</span>
                </button>
              </li>
            ))}
          {parts.data && parts.data.total > parts.data.items.length && <li className="px-3 py-1.5 text-[11px] text-muted-foreground">{parts.data.items.length} of {parts.data.total} shown</li>}
        </ul>
      )}
    </div>
  );
}

function PickConfiguration({ part, onAdd, onCancel, testIdPrefix }: { part: PartSummary; onAdd: (p: PickedPart, q: number) => void; onCancel: () => void; testIdPrefix: "package" | "template" }) {
  const configured = part.configurationCount > 0;
  const detail = useGetPart(part.itemNumber, { query: { enabled: configured, queryKey: getGetPartQueryKey(part.itemNumber) } });
  const [code, setCode] = useState("");
  const [qty, setQty] = useState("1");
  const [error, setError] = useState<string | null>(null);
  function add() {
    if (!/^\d+$/.test(qty.trim()) || Number(qty) < 1 || Number(qty) > 1000000) { setError("Enter a positive whole-number quantity."); return; }
    if (configured && !code) { setError("Select a configuration."); return; }
    const conf = detail.data?.configurations.find((c) => c.code === code);
    if (configured && (detail.isError || !conf)) { setError("Select an available configuration before adding."); return; }
    onAdd({ itemNumber: part.itemNumber, description: part.description, configurationCode: configured ? code : null, configurationName: conf?.name ?? null }, Number(qty));
  }
  return (
    <div className="rounded-sm border border-accent/60 bg-background p-3 space-y-2">
      <p className="text-sm"><b className="font-mono">{part.itemNumber}</b> <span className="text-muted-foreground">{part.description}</span></p>
      <div className="flex flex-wrap items-end gap-2">
        {configured && (
          <label className="flex min-w-0 flex-1 flex-col text-[11px] text-muted-foreground">Configuration
            {detail.isLoading ? <span className="h-8 leading-8 text-xs">Loading…</span> : detail.isError ? <span role="alert" className="text-xs text-destructive">Configurations could not be loaded. <button type="button" className="cursor-pointer underline" onClick={() => detail.refetch()}>Retry</button></span> : (
              <select data-testid="select-new-line-configuration" value={code} onChange={(e) => setCode(e.target.value)}
                className="h-8 rounded-sm border border-input bg-card px-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                <option value="">Select…</option>
                {detail.data?.configurations.map((c) => <option key={c.code} value={c.code}>{c.code}{c.name ? ` — ${c.name}` : ""}</option>)}
              </select>
            )}
          </label>
        )}
        <label className="flex flex-col text-[11px] text-muted-foreground">Qty
          <input data-testid="input-new-line-quantity" inputMode="numeric" value={qty} onChange={(e) => setQty(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }}
            className="h-8 w-20 rounded-sm border border-input bg-card px-2 text-sm text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        </label>
        <button type="button" data-testid={`button-add-${testIdPrefix}-line`} onClick={add} className={`${btn} h-8 bg-primary text-primary-foreground hover:bg-primary/90`}>Add line</button>
        <button type="button" onClick={onCancel} className={`${btn} h-8`}>Cancel</button>
      </div>
      {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    </div>
  );
}
