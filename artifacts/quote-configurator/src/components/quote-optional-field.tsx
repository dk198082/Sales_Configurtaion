import { useRef, useState } from "react";
import { Pencil } from "lucide-react";
import type { QuoteItem, SetQuoteOptional } from "@/lib/quote-items";

export function QuoteOptionalField({ item, onSave, compact = false }: {
  item: QuoteItem; onSave: SetQuoteOptional; compact?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("no");
  const button = useRef<HTMLButtonElement>(null);
  const close = () => { setEditing(false); setFailed(false); button.current?.focus(); };
  const label = `${item.itemNumber}${item.configurationCode ? ` configuration ${item.configurationCode}` : ""}`;
  return <div>
    <button ref={button} type="button" data-testid="button-change-optional"
      aria-label={`Change Optional for ${label}`} aria-expanded={editing} title="Change Optional"
      onClick={() => { setValue(item.optional === true ? "yes" : "no"); setFailed(false); setEditing(true); }}
      className={`inline-flex cursor-pointer items-center gap-1 rounded-sm text-muted-foreground hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${compact ? "text-xs" : "text-sm"}`}>
      {compact && <span>Optional:</span>}<span className="font-medium text-foreground">{item.optional === true ? "Yes" : "No"}</span>
      <Pencil aria-hidden="true" className="h-3 w-3 shrink-0" />
    </button>
    {editing && <form className="mt-2 rounded-sm border border-border bg-muted/40 p-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (onSave(item, value === "yes")) close();
        else setFailed(true);
      }}
      onKeyDown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); } }}>
      <label className="inline-flex items-center gap-2 text-xs">
        Optional
      <select data-testid="select-quote-line-optional" aria-label={`Optional for ${label}`}
        autoFocus value={value}
        onChange={(event) => { setValue(event.target.value); setFailed(false); }}
        className={`cursor-pointer rounded-sm border border-input bg-background text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${compact ? "h-6 px-1" : "h-8 px-2"}`}>
        <option value="no">No</option>
        <option value="yes">Yes</option>
      </select>
      </label>
      <div className="mt-2 flex items-center gap-2">
        <button type="submit" className="rounded-sm bg-primary px-2 py-1 text-xs text-primary-foreground hover:bg-primary/90">Save Optional</button>
        <button type="button" onClick={close} className="rounded-sm px-2 py-1 text-xs text-muted-foreground hover:text-foreground">Cancel</button>
      </div>
      {failed && <p role="alert" className="mt-1 text-xs text-destructive">Optional could not be saved. Please try again.</p>}
    </form>}
  </div>;
}
