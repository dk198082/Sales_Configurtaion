import { useState, type FormEvent } from "react";
import { AlertTriangle, ArrowDown, ArrowUp } from "lucide-react";
import { getGetPartQueryKey, useGetPart, type SoftwarePackage, type SoftwarePackageInput } from "@workspace/api-client-react";
import { SoftwarePackagePartSearch } from "@/components/software-package-part-search";

type DraftLine = {
  key: string; itemNumber: string; configurationCode: string | null; qty: string; discount: string;
  description: string | null; configurationName: string | null; available: boolean; validationError: string | null; configured: boolean;
};

export const pkgButton = "cursor-pointer rounded-sm border border-border px-2.5 py-1 text-xs font-medium transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50";

let seq = 0;
const k = () => `l${++seq}`;

export function SoftwarePackageEditor({ initial, sc1Options, saving, onSave, onCancel }: {
  initial: SoftwarePackage | null;
  sc1Options: string[];
  saving: boolean;
  onSave: (input: SoftwarePackageInput) => Promise<string | null>;
  onCancel: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [sc1, setSc1] = useState(initial?.sc1 ?? "");
  const [lines, setLines] = useState<DraftLine[]>(() => (initial?.lines ?? []).map((l) => ({
    key: k(), itemNumber: l.itemNumber, configurationCode: l.configurationCode, qty: String(l.quantity), discount: String(l.discountPercent), description: l.description,
    configurationName: l.configurationName, available: l.available, validationError: l.validationError, configured: l.configurationCode !== null,
  })));
  const [error, setError] = useState<string | null>(null);
  const sc1Choices = sc1 && !sc1Options.includes(sc1) ? [sc1, ...sc1Options] : sc1Options;

  const patch = (key: string, p: Partial<DraftLine>) => setLines((ls) => ls.map((l) => l.key === key ? { ...l, ...p } : l));
  const move = (i: number, d: number) => setLines((ls) => { const n = [...ls]; [n[i], n[i + d]] = [n[i + d], n[i]]; return n; });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (!name.trim()) return setError("Enter a package name.");
    if (!sc1) return setError("Select a System Type.");
    if (lines.length === 0) return setError("Add at least one line.");
    const bad = lines.find((l) => !/^\d+$/.test(l.qty.trim()) || Number(l.qty) < 1 || Number(l.qty) > 1000000);
    if (bad) return setError(`Enter a positive whole-number quantity for ${bad.itemNumber}.`);
    const badDiscount = lines.find((line) => !/^\d+(\.\d{1,2})?$/.test(line.discount.trim()) || Number(line.discount) > 100);
    if (badDiscount) return setError(`Enter a discount from 0 to 100% for ${badDiscount.itemNumber}.`);
    const noConf = lines.find((l) => l.configured && !l.configurationCode);
    if (noConf) return setError(`Select a configuration for ${noConf.itemNumber}.`);
    const failure = await onSave({ name: name.trim(), sc1, lines: lines.map((l) => ({ itemNumber: l.itemNumber, configurationCode: l.configurationCode, quantity: Number(l.qty), discountPercent: Number(l.discount) })) });
    if (failure) setError(failure);
  }

  return (
    <form onSubmit={submit} data-testid="form-software-package" className="rise border-t-2 border-accent bg-card p-4">
      <fieldset disabled={saving} className="min-w-0 space-y-3">
      <div className="grid gap-3 sm:grid-cols-[1fr_260px]">
        <label className="flex flex-col gap-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">Package name
          <input data-testid="input-package-name" value={name} maxLength={120} onChange={(e) => setName(e.target.value)} autoFocus
            className="h-8 rounded-sm border border-input bg-background px-2 text-sm font-normal normal-case tracking-normal text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
        </label>
        <label className="flex flex-col gap-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-muted-foreground">System Type (SC1)
          <select data-testid="select-package-sc1" value={sc1} onChange={(e) => setSc1(e.target.value)}
            className="h-8 cursor-pointer rounded-sm border border-input bg-background px-2 text-sm font-normal normal-case tracking-normal text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <option value="">Select…</option>
            {sc1Choices.map((s) => <option key={s} value={s}>{s}{sc1Options.includes(s) ? "" : " (no machines)"}</option>)}
          </select>
        </label>
      </div>

      <div className="overflow-x-auto rounded-sm border border-border">
        <table className="w-full text-left text-sm">
          <thead className="bg-muted/60 text-[11px] uppercase tracking-[0.1em] text-muted-foreground"><tr>
            <th className="w-10 px-2 py-1.5" scope="col">#</th>
            <th className="px-2 py-1.5" scope="col">P/N</th>
            <th className="px-2 py-1.5" scope="col">Configuration</th>
            <th className="w-24 px-2 py-1.5" scope="col">Qty</th>
            <th className="w-28 px-2 py-1.5" scope="col">Discount %</th>
            <th className="w-40 px-2 py-1.5" scope="col"><span className="sr-only">Actions</span></th>
          </tr></thead>
          <tbody>
            {lines.length === 0 && <tr><td colSpan={6} className="px-3 py-4 text-center text-xs text-muted-foreground">No lines.</td></tr>}
            {lines.map((l, i) => (
              <tr key={l.key} data-testid={`row-draft-line-${i}`} className={`border-t border-border transition-colors hover:bg-muted/40 ${l.available ? "" : "bg-destructive/5"}`}>
                <td className="px-2 py-1.5 font-mono text-xs text-muted-foreground">{String(i + 1).padStart(2, "0")}</td>
                <td className="px-2 py-1.5">
                  <b className="font-mono">{l.itemNumber}</b>
                  <p className="text-xs text-muted-foreground">{l.description ?? "Not in catalog"}</p>
                  {!l.available && <p className="flex items-center gap-1 text-xs text-destructive"><AlertTriangle className="h-3 w-3" />{l.validationError ?? "Unavailable"}</p>}
                </td>
                <td className="px-2 py-1.5"><LineConfig line={l} onChange={(code, cname) => patch(l.key, { configurationCode: code, configurationName: cname, available: true, validationError: null })} /></td>
                <td className="px-2 py-1.5">
                  <input aria-label={`Quantity for ${l.itemNumber}`} data-testid={`input-draft-qty-${i}`} inputMode="numeric" value={l.qty} onChange={(e) => patch(l.key, { qty: e.target.value })}
                    className="h-7 w-16 rounded-sm border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
                </td>
                <td className="px-2 py-1.5">
                  <input aria-label={`Discount percent for ${l.itemNumber}`} data-testid={`input-draft-discount-${i}`} inputMode="decimal"
                    value={l.discount} onChange={(event) => patch(l.key, { discount: event.target.value })}
                    className="h-7 w-20 rounded-sm border border-input bg-background px-2 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
                </td>
                <td className="px-2 py-1.5">
                  <div className="flex items-center justify-end gap-1">
                    <button type="button" aria-label="Move up" data-testid={`button-line-up-${i}`} disabled={i === 0} onClick={() => move(i, -1)} className={`${pkgButton} px-1.5`}><ArrowUp className="h-3.5 w-3.5" /></button>
                    <button type="button" aria-label="Move down" data-testid={`button-line-down-${i}`} disabled={i === lines.length - 1} onClick={() => move(i, 1)} className={`${pkgButton} px-1.5`}><ArrowDown className="h-3.5 w-3.5" /></button>
                    <button type="button" data-testid={`button-line-remove-${i}`} onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))} className={`${pkgButton} text-destructive`}>Remove</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <SoftwarePackagePartSearch onAdd={(p, q) => setLines((ls) => [...ls, {
        key: k(), itemNumber: p.itemNumber, configurationCode: p.configurationCode, qty: String(q), discount: "0", description: p.description,
        configurationName: p.configurationName, available: true, validationError: null, configured: p.configurationCode !== null,
      }])} />

      {error && <p role="alert" data-testid="text-package-error" className="text-sm text-destructive">{error}</p>}
      <div className="flex items-center gap-2">
        <button type="submit" data-testid="button-save-package" disabled={saving} className={`${pkgButton} bg-primary text-primary-foreground hover:bg-primary/90`}>{saving ? "Saving…" : "Save package"}</button>
        <button type="button" data-testid="button-cancel-package" onClick={onCancel} className={pkgButton}>Cancel</button>
      </div>
      </fieldset>
    </form>
  );
}

function LineConfig({ line, onChange }: { line: DraftLine; onChange: (code: string | null, name: string | null) => void }) {
  const [editing, setEditing] = useState(false);
  const detail = useGetPart(line.itemNumber, { query: { enabled: editing, queryKey: getGetPartQueryKey(line.itemNumber), retry: false } });
  if (!line.configured) return <span className="text-xs text-muted-foreground">None</span>;
  if (!editing) return (
    <button type="button" onClick={() => setEditing(true)} data-testid={`button-edit-config-${line.itemNumber}`}
      className="cursor-pointer rounded-sm px-1 py-0.5 text-left text-xs transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      <span className="font-mono">{line.configurationCode ?? "—"}</span>{line.configurationName ? <span className="text-muted-foreground"> — {line.configurationName}</span> : null}
    </button>
  );
  if (detail.isLoading) return <span className="text-xs text-muted-foreground">Loading…</span>;
  if (detail.isError || !detail.data) return <span role="alert" className="text-xs text-destructive">Not in catalog</span>;
  const configs = detail.data.configurations;
  return (
    <select autoFocus value={line.configurationCode ?? ""} onBlur={() => setEditing(false)} data-testid={`select-line-config-${line.itemNumber}`}
      onChange={(e) => { const c = configs.find((x) => x.code === e.target.value); if (c) onChange(c.code, c.name); setEditing(false); }}
      className="h-7 max-w-[260px] cursor-pointer rounded-sm border border-input bg-background px-1 text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
      {!configs.some((c) => c.code === line.configurationCode) && <option value={line.configurationCode ?? ""}>{line.configurationCode ?? "Select…"} (unavailable)</option>}
      {configs.map((c) => <option key={c.code} value={c.code}>{c.code}{c.name ? ` — ${c.name}` : ""}</option>)}
    </select>
  );
}
